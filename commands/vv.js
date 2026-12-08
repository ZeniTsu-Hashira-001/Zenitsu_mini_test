//commands/vv2.js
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
// HELPERS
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
    name: 'vv',
    aliases: ['viewonce', 'unhide'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const quoted =
            msg.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
            msg.message?.imageMessage?.contextInfo?.quotedMessage ||
            msg.message?.videoMessage?.contextInfo?.quotedMessage;

        if (!quoted) {
            return sock.sendMessage(jid, {
                text:
                    '👁️ *View-Once Saver v2*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.vv2 (reply to a view-once image / video / voice note)\n\n' +
                    '💡 Supports image, video and PTT audio view-once.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (isViewOnceStub(quoted)) {
            return sock.sendMessage(jid, {
                text:
                    '⚠️ *View-Once unavailable*\n\n' +
                    'WhatsApp n’a pas envoyé le média à ce companion.\n' +
                    '👉 Le bot doit être connecté en tant que *companion Android* ' +
                    '(browser: Browsers.android) pour recevoir les view-once.\n\n' +
                    '⚡ _Vérifie la configuration du socket dans main.js._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const media = extractViewOnceMedia(quoted);
        if (!media) {
            return sock.sendMessage(jid, {
                text: '❌ Please reply to a *view-once* image, video or voice note.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const { type, message: mediaMessage } = media;

        try { await sock.sendMessage(jid, { react: { text: '👁️', key: msg.key } }); } catch (_) {}

        try {
            const stream = await downloadContentFromMessage(mediaMessage, type);
            const buffer = await streamToBuffer(stream);

            if (!buffer || buffer.length < 100) throw new Error('Download failed (empty or too small)');

            const sizeMB = (buffer.length / (1024 * 1024)).toFixed(2);
            const caption = mediaMessage.caption || '';

            if (type === 'image') {
                await sock.sendMessage(jid, {
                    image: buffer,
                    caption:
                        (caption ? `📝 ${caption}\n` : '') +
                        `👁️ *View-Once Saved (image)*\n` +
                        `📦 ${sizeMB} MB\n\n` +
                        '⚡ _Zenitsu_',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            else if (type === 'video') {
                await sock.sendMessage(jid, {
                    video: buffer,
                    caption:
                        (caption ? `📝 ${caption}\n` : '') +
                        `👁️ *View-Once Saved (video)*\n` +
                        `📦 ${sizeMB} MB\n\n` +
                        '⚡ _Zenitsu_',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            else if (type === 'audio') {
                const isPtt = mediaMessage.ptt === true;
                const mime = mediaMessage.mimetype || 'audio/ogg; codecs=opus';

                await sock.sendMessage(jid, {
                    text:
                        `🎙️ *View-Once Saved (${isPtt ? 'voice note' : 'audio'})*\n` +
                        `📦 ${sizeMB} MB\n` +
                        `🎧 ${mime.split(';')[0]}\n\n` +
                        '⚡ _Zenitsu_',
                    contextInfo: STYLE,
                }, { quoted: msg });

                try {
                    await sock.sendMessage(jid, {
                        audio: buffer,
                        mimetype: mime,
                        ptt: isPtt,
                        fileName: `viewonce_${Date.now()}.ogg`,
                    }, { quoted: msg });
                } catch (pttErr) {
                    console.warn('⚠️ PTT send failed, trying MP3 fallback:', pttErr.message);
                    const mp3 = await convertToMp3(buffer);
                    await sock.sendMessage(jid, {
                        audio: mp3,
                        mimetype: 'audio/mpeg',
                        ptt: false,
                        fileName: `viewonce_${Date.now()}.mp3`,
                    }, { quoted: msg });
                }
            }

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            console.error('❌ vv2 error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text:
                    '❌ *Failed to save view-once*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Sorry',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};