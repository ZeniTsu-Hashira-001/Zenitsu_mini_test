//commands/sticker2.js
const { downloadMediaMessage } = require('@whiskeysockets/baileys');
const { exec } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const webp = require('node-webpmux');
const axios = require('axios');

const execAsync = promisify(exec);

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════

const DEFAULT_PACK = '🇿enitsu Mini';
const DEFAULT_AUTHOR = '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟';

const MAX_DURATION_SEC = 15;
const MAX_SOURCE_MB = 2048;
const MAX_OUTPUT_BYTES = 950 * 1024;
const MAX_VIDEO_SEND_BYTES = 60 * 1024 * 1024;

const CYBERNOVA_CONTEXT = {
    forwardingScore: 350,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 202,
    },
};

// ═══════════════════════════════════════
// VIEW-ONCE UNWRAPPER
// ═══════════════════════════════════════

function unwrapViewOnce(m) {
    if (!m || typeof m !== 'object') return m;
    const containers = [
        'viewOnceMessage',
        'viewOnceMessageV2',
        'viewOnceMessageV2Extension',
        'documentWithCaptionMessage',
    ];
    for (const c of containers) {
        if (m[c]?.message) return unwrapViewOnce(m[c].message);
    }
    return m;
}

// ═══════════════════════════════════════
// LOCATE MEDIA
// ═══════════════════════════════════════

const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'stickerMessage', 'ptvMessage'];

function locateMedia(msg) {
    const raw = msg.message || {};
    const direct = unwrapViewOnce(raw);

    for (const t of MEDIA_TYPES) {
        if (direct[t]) return { type: t, mediaMessage: direct[t], quotedInfo: null };
    }

    const ctx =
        raw.extendedTextMessage?.contextInfo ||
        raw.imageMessage?.contextInfo ||
        raw.videoMessage?.contextInfo ||
        raw.stickerMessage?.contextInfo ||
        raw.audioMessage?.contextInfo ||
        raw.ptvMessage?.contextInfo ||
        null;

    if (ctx?.quotedMessage) {
        const quoted = unwrapViewOnce(ctx.quotedMessage);
        for (const t of MEDIA_TYPES) {
            if (quoted[t]) return { type: t, mediaMessage: quoted[t], quotedInfo: ctx };
        }
    }

    return null;
}

// ═══════════════════════════════════════
// REPLY CONTEXT
// ═══════════════════════════════════════

function getReplyContext(msg) {
    const raw = msg.message || {};
    const ctx =
        raw.extendedTextMessage?.contextInfo ||
        raw.imageMessage?.contextInfo ||
        raw.videoMessage?.contextInfo ||
        raw.stickerMessage?.contextInfo ||
        raw.audioMessage?.contextInfo ||
        raw.ptvMessage?.contextInfo ||
        null;

    return {
        hasReply: !!ctx?.quotedMessage,
        participant: ctx?.participant || null,
        stanzaId: ctx?.stanzaId || null,
    };
}

// ═══════════════════════════════════════
// DOWNLOAD MEDIA
// ═══════════════════════════════════════

async function downloadMedia(sock, msg, located) {
    const { type, mediaMessage, quotedInfo } = located;

    const normalized =
        type === 'ptvMessage'
            ? { videoMessage: mediaMessage }
            : { [type]: mediaMessage };

    const target = quotedInfo
        ? {
              key: {
                  remoteJid: msg.key.remoteJid,
                  id: quotedInfo.stanzaId || crypto.randomBytes(8).toString('hex'),
                  participant:
                      quotedInfo.participant ||
                      msg.key.participant ||
                      msg.key.remoteJid,
              },
              message: normalized,
          }
        : { ...msg, message: normalized };

    return await downloadMediaMessage(target, 'buffer', {}, {
        logger: undefined,
        reuploadRequest: sock.updateMediaMessage,
    });
}

// ═══════════════════════════════════════
// AUDIO STREAM DETECTION
// ═══════════════════════════════════════

async function hasAudioStream(filePath) {
    try {
        const { stdout } = await execAsync(
            `ffprobe -v error -select_streams a -show_entries stream=codec_type ` +
            `-of default=noprint_wrappers=1:nokey=1 "${filePath}"`,
            { timeout: 10000 }
        );
        return stdout.trim().toLowerCase().includes('audio');
    } catch {
        return false;
    }
}

// ═══════════════════════════════════════
// VIDEO → STICKER (FIXED)
// ═══════════════════════════════════════

async function convertVideoToSticker(inputPath, tmpDir, durationSec) {
    const outputPath = path.join(tmpDir, `sticker_${Date.now()}.webp`);
    const limit = Math.min(Math.max(durationSec || MAX_DURATION_SEC, 1), MAX_DURATION_SEC);

    // Pas de -vsync 0 (incompatible ffmpeg 9). crop=512:512 centré, loop 0, -fs strict.
    const cmd =
        `ffmpeg -y -i "${inputPath}" ` +
        `-t ${limit} ` +
        `-vf "scale=512:512:force_original_aspect_ratio=increase,crop=512:512,fps=15" ` +
        `-c:v libwebp -quality 75 -loop 0 -an -fs 800K ` +
        `"${outputPath}"`;

    try {
        await execAsync(cmd, { timeout: 60000 });
    } catch (err) {
        throw new Error(`FFmpeg video conversion failed: ${err.message}`);
    }

    if (!fs.existsSync(outputPath)) throw new Error('Video sticker output not created');

    let webpBuffer = fs.readFileSync(outputPath);

    // Safety re-encode si dépasse encore la limite WhatsApp
    if (webpBuffer.length > MAX_OUTPUT_BYTES) {
        console.warn(`⚠️ sticker too big (${(webpBuffer.length / 1024).toFixed(0)} KB), re-encoding...`);
        const fallbackPath = path.join(tmpDir, `sticker_small_${Date.now()}.webp`);
        const fallbackCmd =
            `ffmpeg -y -i "${inputPath}" ` +
            `-t ${limit} ` +
            `-vf "scale=384:384:force_original_aspect_ratio=increase,crop=384:384,fps=10" ` +
            `-c:v libwebp -quality 45 -loop 0 -an -fs 700K ` +
            `"${fallbackPath}"`;

        try {
            await execAsync(fallbackCmd, { timeout: 45000 });
            if (fs.existsSync(fallbackPath)) {
                webpBuffer = fs.readFileSync(fallbackPath);
                try { fs.unlinkSync(fallbackPath); } catch (_) {}
            }
        } catch (err) {
            console.warn('⚠️ fallback re-encode failed:', err.message);
        }
    }

    return webpBuffer;
}

// ═══════════════════════════════════════
// IMAGE → STICKER
// ═══════════════════════════════════════

async function convertImageToSticker(inputPath, tmpDir) {
    const outputPath = path.join(tmpDir, `sticker_${Date.now()}.webp`);
    const scale = '512:512';

    const cmd =
        `ffmpeg -y -i "${inputPath}" ` +
        `-vf "scale=${scale}:force_original_aspect_ratio=decrease,format=rgba,` +
        `pad=${scale}:(ow-iw)/2:(oh-ih)/2:color=#00000000" ` +
        `-c:v libwebp -preset default -loop 0 -vsync 0 -pix_fmt yuva420p ` +
        `-quality 80 -compression_level 6 "${outputPath}"`;

    try {
        await execAsync(cmd, { timeout: 30000 });
    } catch (err) {
        throw new Error(`FFmpeg image conversion failed: ${err.message}`);
    }

    if (!fs.existsSync(outputPath)) throw new Error('Image sticker output not created');
    return fs.readFileSync(outputPath);
}

// ═══════════════════════════════════════
// METADATA
// ═══════════════════════════════════════

async function addMetadata(webpBuffer, packname, author) {
    try {
        const img = new webp.Image();
        await img.load(webpBuffer);

        const json = {
            'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': packname,
            'sticker-pack-publisher': author,
            emojis: ['⚡'],
        };

        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
        ]);

        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;
        return await img.save(null);
    } catch (err) {
        console.log('⚠️ Metadata injection failed:', err.message);
        return webpBuffer;
    }
}

// ═══════════════════════════════════════
// PROFILE PICTURE (robuste + fallback IQ)
// ═══════════════════════════════════════

async function getProfilePicUrl(sock, jid) {
    // 1. Méthode standard
    try {
        const url = await sock.profilePictureUrl(jid, 'image');
        if (url && typeof url === 'string' && url.startsWith('http')) {
            return url;
        }
    } catch (err) {
        console.warn(`⚠️ profilePictureUrl threw for ${jid}: ${err.message}`);
    }

    // 2. Fallback IQ direct (contourne le bug 500 / URL vide)
    if (typeof sock.query !== 'function') return null;

    try {
        const result = await sock.query({
            tag: 'iq',
            attrs: {
                target: jid,
                to: 's.whatsapp.net',
                type: 'get',
                xmlns: 'w:profile:picture',
            },
            content: [{ tag: 'picture', attrs: { type: 'image', query: 'url' } }],
        });

        const content = result?.content || [];
        const pictureNode = Array.isArray(content)
            ? content.find((n) => n?.tag === 'picture')
            : null;
        const url = pictureNode?.attrs?.url;
        if (url && typeof url === 'string' && url.startsWith('http')) {
            return url;
        }
    } catch (err) {
        console.warn(`⚠️ IQ fallback failed for ${jid}: ${err.message}`);
    }

    return null;
}

async function processProfilePicture(sock, msg, jid, participant, packname, author) {
    try { await sock.sendMessage(jid, { react: { text: '🖼️', key: msg.key } }); } catch (_) {}

    try {
        const url = await getProfilePicUrl(sock, participant);
        if (!url) throw new Error('User has no profile picture or it is hidden');

        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 15000,
            headers: { 'User-Agent': 'Mozilla/5.0' },
            maxContentLength: 10 * 1024 * 1024,
        });
        const buffer = Buffer.from(res.data);
        if (!buffer || buffer.length < 100) throw new Error('PP download failed');

        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-pp-'));
        try {
            const inputPath = path.join(tmpDir, 'input');
            fs.writeFileSync(inputPath, buffer);

            const webpBuffer = await convertImageToSticker(inputPath, tmpDir);
            const finalBuffer = await addMetadata(webpBuffer, packname, author);

            await sock.sendMessage(jid, {
                sticker: finalBuffer,
                contextInfo: CYBERNOVA_CONTEXT,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
        } finally {
            try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
        }
    } catch (err) {
        console.error('❌ sticker2 pp error:', err.message);
        try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
        await sock.sendMessage(jid, {
            text:
                '❌ *Could not fetch profile picture*\n\n' +
                `${err.message}\n\n` +
                '💡 The user may have hidden their PP from strangers.',
            contextInfo: CYBERNOVA_CONTEXT,
        }, { quoted: msg });
    }
}

// ═══════════════════════════════════════
// MENU
// ═══════════════════════════════════════

function sendMenu(sock, msg, jid) {
    return sock.sendMessage(jid, {
        text:
            '🎨 *Sticker Maker Pro*\n\n' +
            '⚡ *Usage:*\n' +
            '• Reply to image/video/sticker → .s [pack] [author]\n' +
            '• Reply to a user\'s message → .s (their PP)\n' +
            '• Just .s → this menu\n\n' +
            '✨ *Features:*\n' +
            `• Images, GIFs, videos up to ${MAX_DURATION_SEC}s\n` +
            '• View-once and video-notes supported\n' +
            '• Videos with sound → sticker + original video\n' +
            '• Re-sticker existing stickers (new pack/author)\n' +
            '• Profile picture → sticker\n\n' +
            `📦 *Default pack:* ${DEFAULT_PACK}\n` +
            `🎨 *Default author:* ${DEFAULT_AUTHOR}`,
        contextInfo: CYBERNOVA_CONTEXT,
    }, { quoted: msg });
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'svid',
    aliases: ['stickertest', 'stickvid', 'stickvideo', 'stvid'],
    category: 'media',

    async execute({ sock, msg, args, jid }) {
        const located = locateMedia(msg);
        const reply = getReplyContext(msg);

        const packname = args[0] || DEFAULT_PACK;
        const author = args.slice(1).join(' ') || DEFAULT_AUTHOR;

        // ─────────────────────────────
        // Priority 1 : media (direct or replied)
        // ─────────────────────────────
        if (located) {
            try { await sock.sendMessage(jid, { react: { text: '🎨', key: msg.key } }); } catch (_) {}

            const { type, mediaMessage } = located;
            const seconds = mediaMessage?.seconds || 0;

            if ((type === 'videoMessage' || type === 'ptvMessage') && seconds > MAX_DURATION_SEC) {
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                return sock.sendMessage(jid, {
                    text:
                        `⚠️ *Video too long*\n\n` +
                        `Max: ${MAX_DURATION_SEC}s\n` +
                        `Yours: ${seconds}s\n\n` +
                        '💡 Trim it or send a shorter one.',
                    contextInfo: CYBERNOVA_CONTEXT,
                }, { quoted: msg });
            }

            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-'));
            const inputPath = path.join(tmpDir, 'input');

            try {
                const buffer = await downloadMedia(sock, msg, located);
                if (!buffer || buffer.length < 100) throw new Error('Download failed');

                // Existing sticker → repack only
                if (type === 'stickerMessage') {
                    const newBuffer = await addMetadata(buffer, packname, author);
                    await sock.sendMessage(jid, {
                        sticker: newBuffer,
                        contextInfo: CYBERNOVA_CONTEXT,
                    }, { quoted: msg });
                    try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
                    return;
                }

                fs.writeFileSync(inputPath, buffer);

                const isVideo = type === 'videoMessage' || type === 'ptvMessage';
                const videoHasAudio = isVideo ? await hasAudioStream(inputPath) : false;

                let webpBuffer;
                if (isVideo) {
                    webpBuffer = await convertVideoToSticker(inputPath, tmpDir, seconds);
                } else {
                    webpBuffer = await convertImageToSticker(inputPath, tmpDir);
                }

                if (!webpBuffer || webpBuffer.length < 100) throw new Error('Conversion failed');

                const finalBuffer = await addMetadata(webpBuffer, packname, author);

                // Send sticker
                await sock.sendMessage(jid, {
                    sticker: finalBuffer,
                    contextInfo: CYBERNOVA_CONTEXT,
                }, { quoted: msg });

                // Auto stickervideo if video has audio
                if (isVideo && videoHasAudio) {
                    const sizeMB = (buffer.length / (1024 * 1024)).toFixed(2);

                    if (buffer.length > MAX_VIDEO_SEND_BYTES) {
                        await sock.sendMessage(jid, {
                            text:
                                `⚠️ *Original video skipped*\n\n` +
                                `📦 Size: ${sizeMB} MB (limit ${Math.round(MAX_VIDEO_SEND_BYTES / 1024 / 1024)} MB)\n` +
                                '💡 Sticker was created, but the original video is too large to send.',
                            contextInfo: CYBERNOVA_CONTEXT,
                        }, { quoted: msg });
                    } else {
                        try {
                            await sock.sendMessage(jid, {
                                video: buffer,
                                mimetype: 'video/mp4',
                                caption:
                                    `🎬 *Original video (with sound)*\n` +
                                    `📦 ${sizeMB} MB\n\n` +
                                    '⚡ _Zenitsu_',
                            }, { quoted: msg });
                        } catch (vidErr) {
                            console.warn('⚠️ stickervideo video send failed, trying doc:', vidErr.message);
                            try {
                                await sock.sendMessage(jid, {
                                    document: buffer,
                                    mimetype: 'video/mp4',
                                    fileName: `stickervideo_${Date.now()}.mp4`,
                                    caption: '🎬 *Original video (with sound)*',
                                }, { quoted: msg });
                            } catch (docErr) {
                                console.warn('⚠️ stickervideo doc fallback failed:', docErr.message);
                            }
                        }
                    }
                }

                try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

            } catch (err) {
                console.error('❌ sticker2 error:', err.message);
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                await sock.sendMessage(jid, {
                    text: `❌ *Failed:* ${err.message}`,
                    contextInfo: CYBERNOVA_CONTEXT,
                }, { quoted: msg });
            } finally {
                try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
            }
            return;
        }

        // ─────────────────────────────
        // Priority 2 : reply to user → their PP
        // ─────────────────────────────
        if (reply.hasReply && reply.participant) {
            return processProfilePicture(sock, msg, jid, reply.participant, packname, author);
        }

        // ─────────────────────────────
        // Priority 3 : menu
        // ─────────────────────────────
        return sendMenu(sock, msg, jid);
    },
};