//commands/saveforme.js
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');
const { spawn } = require('child_process');

// ═══════════════════════════════════════
// STYLE
// ═══════════════════════════════════════

const STYLE = {
    forwardingScore: 350,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 202,
    },
};

// ═══════════════════════════════════════
// JID UTILS
// ═══════════════════════════════════════

function normalizeJid(jid) {
    if (!jid) return '';
    const [user, server] = jid.split('@');
    const bareUser = user.split(':')[0];
    return server ? `${bareUser}@${server}` : bareUser;
}

function getRawNumber(jid) {
    if (!jid) return '';
    return normalizeJid(jid).split('@')[0];
}

// ═══════════════════════════════════════
// VÉRIFICATION OWNER (via main.js)
// ═══════════════════════════════════════

function isOwnerOfThisBot(sock, senderJid, msg) {
    if (!senderJid) return false;
    if (msg?.key?.fromMe === true) return true;

    const senderRaw = getRawNumber(senderJid);
    const botIds = [];
    if (sock.user?.id)  botIds.push(getRawNumber(sock.user.id));
    if (sock.user?.lid) botIds.push(getRawNumber(sock.user.lid));
    if (botIds.includes(senderRaw)) return true;

    try {
        const main = require('../main.js');
        if (main && typeof main.isOwner === 'function') {
            const result = main.isOwner(sock, senderJid, msg);
            if (result === true) return true;
        }
        if (main && typeof main.findBotKey === 'function' && typeof main.isBotOwner === 'function') {
            const key = main.findBotKey(sock);
            if (main.isBotOwner(sock, key, senderJid, msg)) return true;
        }
        if (main?.CONFIG) {
            const ownerJid = main.CONFIG.OWNER_JID ? normalizeJid(main.CONFIG.OWNER_JID) : '';
            const ownerLid = main.CONFIG.OWNER_LID ? normalizeJid(main.CONFIG.OWNER_LID) : '';
            const senderNorm = normalizeJid(senderJid);
            if (ownerJid && senderNorm === ownerJid) return true;
            if (ownerLid && senderNorm === ownerLid) return true;
            if (main.CONFIG.ownerNumber && senderRaw === main.CONFIG.ownerNumber) return true;
        }
    } catch (e) {
        console.log('⚠️ saveforme owner check fallback:', e.message);
    }

    const ownerNumber = process.env.OWNER_NUMBER || process.env.BOT_OWNER || '';
    if (ownerNumber && senderRaw === ownerNumber.replace(/[^0-9]/g, '')) return true;

    return false;
}

function getOwnerJid(sock, senderJid) {
    try {
        const main = require('../main.js');
        if (main?.CONFIG?.OWNER_JID) {
            const jid = normalizeJid(main.CONFIG.OWNER_JID);
            if (jid) return jid;
        }
    } catch (_) {}

    try {
        const main = require('../main.js');
        if (main?.CONFIG?.OWNER_LID) {
            const jid = normalizeJid(main.CONFIG.OWNER_LID);
            if (jid) return jid;
        }
    } catch (_) {}

    const envOwner = process.env.OWNER_NUMBER || process.env.BOT_OWNER || '';
    if (envOwner) {
        const num = envOwner.replace(/[^0-9]/g, '');
        if (num) return `${num}@s.whatsapp.net`;
    }

    if (senderJid) {
        const norm = normalizeJid(senderJid);
        if (norm.includes('@s.whatsapp.net')) return norm;
        if (norm.includes('@lid')) return norm;
    }

    if (sock.user?.id) {
        const norm = normalizeJid(sock.user.id);
        if (norm.includes('@s.whatsapp.net')) return norm;
    }
    if (sock.user?.lid) {
        return normalizeJid(sock.user.lid);
    }

    return null;
}

// ═══════════════════════════════════════
// VIEW-ONCE HELPERS
// ═══════════════════════════════════════

function unwrapViewOnce(quoted) {
    if (!quoted || typeof quoted !== 'object') return null;
    const wrappers = ['viewOnceMessageV2Extension', 'viewOnceMessageV2', 'viewOnceMessage'];
    for (const w of wrappers) {
        const inner = quoted[w]?.message;
        if (inner && typeof inner === 'object') return inner;
    }
    return null;
}

function isViewOnceStub(quoted) {
    const stubParams = quoted?.messageStubParameters || [];
    if (Array.isArray(stubParams) && stubParams.includes('view_once_unavailable')) {
        return true;
    }
    const inner = unwrapViewOnce(quoted);
    if (inner) {
        const media = inner.imageMessage || inner.videoMessage || inner.audioMessage;
        if (media && !media.mediaKey && !media.url) return true;
    }
    return false;
}

function extractViewOnceMedia(quoted) {
    const inner = unwrapViewOnce(quoted);
    if (inner) {
        if (inner.imageMessage) return { type: 'image', message: inner.imageMessage };
        if (inner.videoMessage) return { type: 'video', message: inner.videoMessage };
        if (inner.audioMessage) return { type: 'audio', message: inner.audioMessage };
    }
    if (quoted.imageMessage?.viewOnce) return { type: 'image', message: quoted.imageMessage };
    if (quoted.videoMessage?.viewOnce) return { type: 'video', message: quoted.videoMessage };
    if (quoted.audioMessage?.viewOnce) return { type: 'audio', message: quoted.audioMessage };
    return null;
}

function convertToMp3(inputBuffer) {
    return new Promise((resolve, reject) => {
        let ffmpeg;
        try {
            ffmpeg = spawn('ffmpeg', [
                '-loglevel', 'error',
                '-i', 'pipe:0',
                '-vn',
                '-acodec', 'libmp3lame',
                '-ab', '128k',
                '-f', 'mp3',
                'pipe:1',
            ]);
        } catch (err) {
            return reject(err);
        }
        const chunks = [];
        ffmpeg.stdout.on('data', (c) => chunks.push(c));
        ffmpeg.stderr.on('data', () => {});
        ffmpeg.on('error', reject);
        ffmpeg.on('close', (code) => {
            if (code === 0 && chunks.length) resolve(Buffer.concat(chunks));
            else reject(new Error(`ffmpeg exited with code ${code}`));
        });
        ffmpeg.stdin.on('error', () => {});
        ffmpeg.stdin.write(inputBuffer);
        ffmpeg.stdin.end();
    });
}

async function streamToBuffer(stream) {
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
    return buffer;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'vv2',
    aliases: ['vvself', 'vvme'],
    category: 'owner',

    async execute({ sock, msg, args, jid }) {
        const senderJid = msg.key.participant || msg.key.remoteJid;

        // ⭐ OWNER ONLY (silencieux)
        if (!isOwnerOfThisBot(sock, senderJid, msg)) {
            return;
        }

        // ─────────────────────────────────
        // Récupérer le message répond
        // ─────────────────────────────────
        const contextInfo = msg.message?.extendedTextMessage?.contextInfo
            || msg.message?.imageMessage?.contextInfo
            || msg.message?.videoMessage?.contextInfo;

        const quoted = contextInfo?.quotedMessage;
        if (!quoted) return;

        // ─────────────────────────────────
        // Stub detection (silencieuse)
        // ─────────────────────────────────
        if (isViewOnceStub(quoted)) {
            console.log('⚠️ saveforme: stub detected (view_once_unavailable) — check browser Android');
            return;
        }

        // ─────────────────────────────────
        // Extract media (image / video / audio)
        // ─────────────────────────────────
        const media = extractViewOnceMedia(quoted);
        if (!media) return;

        const { type: mediaType, message: mediaMessage } = media;

        try {
            const targetJid = getOwnerJid(sock, senderJid);
            if (!targetJid) {
                console.log('❌ vv2: no target JID found');
                return;
            }

            console.log(`📤 vv2: sending ${mediaType} to ${targetJid}`);

            const stream = await downloadContentFromMessage(mediaMessage, mediaType);
            const buffer = await streamToBuffer(stream);

            if (!buffer || buffer.length < 100) {
                console.log('❌ saveforme: empty buffer');
                return;
            }

            const caption = mediaMessage.caption || '';
            const senderNumber = getRawNumber(senderJid);
            const chatName = jid.endsWith('@g.us')
                ? `Group: ${jid.split('@')[0]}`
                : 'Private Chat';
            const sizeMB = (buffer.length / (1024 * 1024)).toFixed(2);
            const savedAt = new Date().toLocaleString('en-US', { timeZone: 'UTC' }) + ' UTC';
            const senderMention = senderNumber ? `${senderNumber}@s.whatsapp.net` : null;

            const infoText =
                '👁️ *View-Once Saved*\n\n' +
                `👤 *From:* ${senderMention ? `@${senderNumber}` : 'Unknown'}\n` +
                `💬 *Chat:* ${chatName}\n` +
                `📄 *Type:* ${mediaType.toUpperCase()}\n` +
                (caption ? `📝 *Caption:* ${caption}\n` : '') +
                `📦 *Size:* ${sizeMB} MB\n` +
                `🕒 *Saved:* ${savedAt}\n\n` +
                '⚡ _Zenitsu View-Once Saver_';

            const contextWithMention = {
                ...STYLE,
                mentionedJid: senderMention ? [senderMention] : [],
            };

            // ─────────────────────────────────
            // Envoi selon le type
            // ─────────────────────────────────
            if (mediaType === 'image') {
                await sock.sendMessage(targetJid, {
                    image: buffer,
                    caption: infoText,
                    contextInfo: contextWithMention,
                });
            }

            else if (mediaType === 'video') {
                await sock.sendMessage(targetJid, {
                    video: buffer,
                    caption: infoText,
                    mimetype: 'video/mp4',
                    contextInfo: contextWithMention,
                });
            }

            else if (mediaType === 'audio') {
                const isPtt = mediaMessage.ptt === true;
                const mime = mediaMessage.mimetype || 'audio/ogg; codecs=opus';

                // Essai PTT direct
                try {
                    await sock.sendMessage(targetJid, {
                        audio: buffer,
                        mimetype: mime,
                        ptt: isPtt,
                        fileName: `viewonce_${Date.now()}.ogg`,
                    });
                } catch (pttErr) {
                    console.warn('⚠️ saveforme PTT failed, MP3 fallback:', pttErr.message);
                    const mp3 = await convertToMp3(buffer);
                    await sock.sendMessage(targetJid, {
                        audio: mp3,
                        mimetype: 'audio/mpeg',
                        ptt: false,
                        fileName: `viewonce_${Date.now()}.mp3`,
                    });
                }

                // Puis la carte d’infos
                await sock.sendMessage(targetJid, {
                    text: infoText,
                    contextInfo: contextWithMention,
                });
            }

            console.log(`✅ saveforme: ${mediaType} (${sizeMB} MB) sent to owner`);

        } catch (err) {
            console.error('❌ saveforme:', err.message);
        }
    },
};