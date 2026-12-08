//commands/downloadweb.js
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

const API_BASE = 'https://apis.davidcyriltech.my.id/tools/downloadweb?url=';
const API_TIMEOUT = 60000;                    // saveweb2zip peut être lent
const DOWNLOAD_TIMEOUT = 120000;
const MAX_ARCHIVE_MB = 80;
const MAX_ARCHIVE_BYTES = MAX_ARCHIVE_MB * 1024 * 1024;

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(url) {
    try {
        const u = new URL(url);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}

function getHostname(url) {
    try { return new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '_'); }
    catch { return 'site'; }
}

async function downloadBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: DOWNLOAD_TIMEOUT,
        maxContentLength: MAX_ARCHIVE_BYTES,
        maxBodyLength: MAX_ARCHIVE_BYTES,
        headers: {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
    });
    const buf = Buffer.from(res.data);
    if (buf.length < 100) throw new Error('Downloaded archive is empty or too small');
    if (buf.length > MAX_ARCHIVE_BYTES) throw new Error(`Archive exceeds ${MAX_ARCHIVE_MB} MB`);
    return buf;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'downloadweb',
    aliases: ['sitezip', 'webdl', 'saveweb'],
    category: 'downloader',

    async execute({ sock, msg, args, jid }) {
        const url = args.join(' ').trim();

        if (!url) {
            return sock.sendMessage(jid, {
                text:
                    '🌐 *Website Source Downloader*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.downloadweb <url>\n\n' +
                    '✨ *Example:*\n' +
                    '.downloadweb https://example.com\n\n' +
                    `💡 Archive is delivered as a .zip (max ${MAX_ARCHIVE_MB} MB)`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (!isValidUrl(url)) {
            return sock.sendMessage(jid, {
                text:
                    '⚠️ *Invalid URL*\n\n' +
                    'Please provide a valid http/https link.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🌐', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🌐 *Cloning website...*\n\n' +
                    `📡 _${url}_\n\n` +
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
        let archiveUrl;
        try {
            const { data } = await axios.get(
                `${API_BASE}${encodeURIComponent(url)}`,
                { timeout: API_TIMEOUT }
            );

            if (!data || data.success !== true && data.success !== 'true') {
                throw new Error(data?.message || 'API returned failure');
            }

            const inner = data.response || {};
            if (inner.success !== true) {
                throw new Error('Inner response: success !== true');
            }
            if (inner.isFinished !== true) {
                throw new Error('Archive is not finished yet, try again');
            }

            archiveUrl = inner.downloadUrl;
            if (!archiveUrl) throw new Error('No downloadUrl in response');
        } catch (err) {
            await deleteWait();
            console.error('❌ downloadweb API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Website clone failed*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Try again or check that the site is reachable.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // DOWNLOAD ARCHIVE
        // ═══════════════════
        let buffer;
        try {
            console.log(`⬇️ downloadweb: fetching archive for ${url}...`);
            buffer = await downloadBuffer(archiveUrl);
        } catch (err) {
            await deleteWait();
            console.error('❌ downloadweb archive error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Archive download failed*\n\n' +
                    `${err.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        const sizeMB = (buffer.length / (1024 * 1024)).toFixed(2);
        const hostname = getHostname(url);
        const fileName = `${hostname}_source.zip`;

        // ═══════════════════
        // SEND ZIP
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                document: buffer,
                mimetype: 'application/zip',
                fileName,
                caption:
                    `🌐 *Website Source Archive*\n\n` +
                    `📡 *URL:* ${url}\n` +
                    `📦 *Size:* ${sizeMB} MB\n` +
                    `📁 *File:* ${fileName}\n\n` +
                    '⚡ _Cloned by Zenitsu_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log(`✅ downloadweb: ${fileName} (${sizeMB} MB) sent`);

        } catch (sendErr) {
            console.error('❌ downloadweb send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text:
                    '❌ *Failed to send archive*\n\n' +
                    `${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};