//commands/googledrive.js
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

const API_BASE = 'https://apis.davidcyriltech.my.id/gdrive?url=';
const API_TIMEOUT = 30000;
const DOWNLOAD_TIMEOUT = 180000;
const MAX_FILE_MB = 150;                     // ajuste selon ton plan Render
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidDriveUrl(url) {
    try {
        const u = new URL(url);
        return /(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$/.test(u.hostname);
    } catch {
        return false;
    }
}

function sanitizeFilename(name, fallback = 'file') {
    if (!name || typeof name !== 'string') return fallback;
    const cleaned = name
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .substring(0, 120);
    return cleaned || fallback;
}

async function downloadBuffer(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: DOWNLOAD_TIMEOUT,
        maxContentLength: MAX_FILE_BYTES,
        maxBodyLength: MAX_FILE_BYTES,
        headers: {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
    });
    const buf = Buffer.from(res.data);
    if (buf.length < 100) throw new Error('Downloaded file too small or empty');
    if (buf.length > MAX_FILE_BYTES) throw new Error(`File exceeds ${MAX_FILE_MB} MB`);
    return buf;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'googledrive',
    aliases: ['gdrive', 'gdrivedl', 'drivedl'],
    category: 'downloader',

    async execute({ sock, msg, args, jid }) {
        const url = args.join(' ').trim();

        if (!url) {
            return sock.sendMessage(jid, {
                text:
                    '📁 *Google Drive Downloader*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.googledrive <drive link>\n\n' +
                    '✨ *Example:*\n' +
                    '.googledrive https://drive.google.com/file/d/XXXX/view\n\n' +
                    `💡 Max file size: ${MAX_FILE_MB} MB`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (!isValidDriveUrl(url)) {
            return sock.sendMessage(jid, {
                text:
                    '⚠️ *Invalid link*\n\n' +
                    'Please provide a valid Google Drive URL.\n\n' +
                    '⚡ Example:\n' +
                    '.googledrive https://drive.google.com/file/d/XXXX/view',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📁', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text: '📁 *Fetching file info...*\n\n⏳ Please wait.',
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
        let info;
        try {
            const { data } = await axios.get(
                `${API_BASE}${encodeURIComponent(url)}`,
                { timeout: API_TIMEOUT }
            );

            if (!data || data.success !== true) {
                throw new Error(data?.message || 'API returned failure');
            }

            const downloadLink = data.download_link || data.api_download;
            if (!downloadLink) throw new Error('No download link in response');

            info = {
                name: sanitizeFilename(data.name, 'drive_file'),
                mimeType: data.mimeType || 'application/octet-stream',
                sizeKB: parseInt(data.size, 10) || 0,
                sizeText: data.size || '',
                downloadLink,
            };
        } catch (err) {
            await deleteWait();
            console.error('❌ googledrive API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Failed to fetch file info*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Check that the file is shared publicly (Anyone with the link).',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Taille annoncée ───
        if (info.sizeKB > MAX_FILE_MB * 1024) {
            await deleteWait();
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    `❌ *File too large*\n\n` +
                    `📦 Size: ${info.sizeText}\n` +
                    `🚫 Limit: ${MAX_FILE_MB} MB\n\n` +
                    '⚡ The file cannot be downloaded due to server limits.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // DOWNLOAD
        // ═══════════════════
        let buffer;
        try {
            console.log(`⬇️ googledrive: ${info.name} (${info.sizeText})...`);
            buffer = await downloadBuffer(info.downloadLink);
        } catch (err) {
            await deleteWait();
            console.error('❌ googledrive download error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Download failed*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ The file may be restricted or too large.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        const realSizeMB = (buffer.length / (1024 * 1024)).toFixed(2);

        // ═══════════════════
        // SEND AS DOCUMENT
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                document: buffer,
                mimetype: info.mimeType,
                fileName: info.name,
                caption:
                    `📁 *Google Drive File*\n\n` +
                    `📄 *Name:* ${info.name}\n` +
                    `📦 *Size:* ${realSizeMB} MB\n` +
                    `📎 *Type:* ${info.mimeType}\n` +
                    `🔗 ${url}\n\n` +
                    '⚡ _Downloaded by Zenitsu_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log(`✅ googledrive: ${info.name} (${realSizeMB} MB) sent`);

        } catch (sendErr) {
            console.error('❌ googledrive send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text:
                    '❌ *Failed to send file*\n\n' +
                    `${sendErr.message}\n\n` +
                    '⚡ File may be too large for WhatsApp.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};