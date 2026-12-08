//commands/suno.js
const axios = require('axios');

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
// CONFIG
// ═══════════════════════════════════════

const API_BASE = 'https://api.nexray.eu.cc/ai/suno?prompt=';
const API_TIMEOUT = 60000;              // la génération peut prendre jusqu’à 60s
const DOWNLOAD_TIMEOUT = 120000;
const MAX_AUDIO_MB = 30;
const MAX_AUDIO_BYTES = MAX_AUDIO_MB * 1024 * 1024;
const MAX_PROMPT_LEN = 500;
const LYRICS_TEXT_MAX = 2500;           // au-delà : envoi en .txt

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function cleanTitle(t, fb = 'generated_music') {
    if (!t || typeof t !== 'string') return fb;
    const c = t
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .substring(0, 80);
    return c || fb;
}

function formatDuration(sec) {
    if (!sec || typeof sec !== 'number' || sec <= 0) return '';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
}

async function downloadBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: DOWNLOAD_TIMEOUT,
        maxContentLength: MAX_AUDIO_BYTES,
        maxBodyLength: MAX_AUDIO_BYTES,
        headers: {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
    });
    const buf = Buffer.from(res.data);
    if (buf.length < 1024) throw new Error('Downloaded file too small');
    if (buf.length > MAX_AUDIO_BYTES) throw new Error(`File exceeds ${MAX_AUDIO_MB} MB`);
    return buf;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'suno',
    aliases: ['musicgen', 'aimusic', 'sunoai'],
    category: 'ai',

    async execute({ sock, msg, args, jid }) {
        const prompt = args.join(' ').trim();

        // ─── Sans prompt → aide ───
        if (!prompt) {
            return sock.sendMessage(jid, {
                text:
                    '🎵 *Suno AI Music Generator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.suno <description>\n\n' +
                    '✨ *Examples:*\n' +
                    '.suno beautiful anime girl, cherry blossoms, sunset\n' +
                    '.suno lofi hip-hop, rainy night, jazzy piano\n' +
                    '.suno epic orchestral battle theme\n\n' +
                    '⏳ _Generation takes 20-60 seconds._\n' +
                    '📌 _Tip: describe style, mood, instruments, and vibe._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Longueur du prompt ───
        if (prompt.length > MAX_PROMPT_LEN) {
            return sock.sendMessage(jid, {
                text:
                    `⚠️ *Prompt too long*\n\n` +
                    `Max: ${MAX_PROMPT_LEN} characters\n` +
                    `Yours: ${prompt.length}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🎵', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente (supprimé à la fin) ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🎵 *Generating music...*\n\n' +
                    `📝 _${prompt.substring(0, 120)}${prompt.length > 120 ? '…' : ''}_\n\n` +
                    '⏳ This can take up to 60 seconds.',
                contextInfo: STYLE,
            }, { quoted: msg });
            waitKey = waitMsg?.key;
        } catch (_) {}

        const deleteWait = async () => {
            if (!waitKey) return;
            try { await sock.sendMessage(jid, { delete: waitKey }); } catch (_) {}
        };

        // ═══════════════════
        // API CALL
        // ═══════════════════
        let result;
        try {
            const { data } = await axios.get(
                `${API_BASE}${encodeURIComponent(prompt)}`,
                { timeout: API_TIMEOUT }
            );

            if (!data || data.status !== true) {
                throw new Error(data?.message || 'API returned status:false');
            }

            result = data.result;
            if (!result || !result.url) {
                throw new Error('No audio URL in response');
            }
        } catch (err) {
            await deleteWait();
            console.error('❌ suno API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            const isTimeout =
                err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '');

            return sock.sendMessage(jid, {
                text: isTimeout
                    ? '❌ *Generation timed out*\n\nThe API took more than 60s to respond.\n\n⚡ Try again or simplify your prompt.'
                    : `❌ *Generation failed*\n\n${err.message}\n\n⚡ Try again in a moment.`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // EXTRACT FIELDS
        // ═══════════════════
        const title = cleanTitle(result.title, 'generated_music');
        const tags = (result.tags || '').trim();
        const duration = formatDuration(result.duration);
        const thumbnail = result.thumbnail || '';
        const lyrics = (result.lyrics || '').trim();

        // ═══════════════════
        // DOWNLOAD AUDIO + THUMB (parallel)
        // ═══════════════════
        const [audioRes, thumbRes] = await Promise.allSettled([
            downloadBuffer(result.url),
            thumbnail ? downloadBuffer(thumbnail) : Promise.resolve(null),
        ]);

        const audioBuffer = audioRes.status === 'fulfilled' ? audioRes.value : null;
        const thumbBuffer = thumbRes.status === 'fulfilled' ? thumbRes.value : null;

        await deleteWait();

        if (!audioBuffer) {
            console.error('❌ suno audio download failed:', audioRes.reason?.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Audio download failed*\n\n' +
                    `${audioRes.reason?.message || 'Unknown error'}\n\n` +
                    '⚡ The song was generated but the file could not be fetched.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const sizeMB = (audioBuffer.length / (1024 * 1024)).toFixed(2);

        const caption =
            `🎵 *${title}*\n\n` +
            (tags ? `🏷️ *Tags:* ${tags}\n` : '') +
            (duration ? `⏱️ *Duration:* ${duration}\n` : '') +
            `📦 *Size:* ${sizeMB} MB\n\n` +
            `📝 *Prompt:* ${prompt.substring(0, 100)}${prompt.length > 100 ? '…' : ''}\n\n` +
            '⚡ _Generated by Suno AI · Zenitsu_';

        // ═══════════════════
        // SEND INFO CARD (image + caption)
        // ═══════════════════
        try {
            if (thumbBuffer) {
                await sock.sendMessage(jid, {
                    image: thumbBuffer,
                    caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, {
                    text: caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
        } catch (imgErr) {
            console.warn('⚠️ suno thumbnail send failed:', imgErr.message);
            try {
                await sock.sendMessage(jid, { text: caption, contextInfo: STYLE }, { quoted: msg });
            } catch (_) {}
        }

        // ═══════════════════
        // SEND AUDIO (fallback: document)
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                audio: audioBuffer,
                mimetype: 'audio/mpeg',
                ptt: false,
                fileName: `${title}.mp3`,
            }, { quoted: msg });
        } catch (audErr) {
            console.error('❌ suno audio send failed:', audErr.message);
            try {
                await sock.sendMessage(jid, {
                    document: audioBuffer,
                    mimetype: 'audio/mpeg',
                    fileName: `${title}.mp3`,
                    caption: `🎵 ${title}`,
                }, { quoted: msg });
            } catch (docErr) {
                console.error('❌ suno doc fallback failed:', docErr.message);
            }
        }

        // ═══════════════════
        // SEND LYRICS (text if short, .txt if long)
        // ═══════════════════
        if (lyrics) {
            try {
                if (lyrics.length <= LYRICS_TEXT_MAX) {
                    await sock.sendMessage(jid, {
                        text: `📜 *Lyrics — ${title}*\n\n${lyrics}`,
                        contextInfo: STYLE,
                    }, { quoted: msg });
                } else {
                    await sock.sendMessage(jid, {
                        document: Buffer.from(lyrics, 'utf8'),
                        mimetype: 'text/plain',
                        fileName: `${title}_lyrics.txt`,
                        caption: `📜 *Lyrics — ${title}*`,
                    }, { quoted: msg });
                }
            } catch (lyrErr) {
                console.warn('⚠️ suno lyrics send failed:', lyrErr.message);
            }
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};