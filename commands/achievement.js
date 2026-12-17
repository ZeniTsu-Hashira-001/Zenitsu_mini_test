//commands/achievement.js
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

const POPCAT_API = 'https://api.popcat.xyz/v2/achievement';
const MCGEN_API = 'https://mcgen.menzerath.eu/api/v1/achievement';
const TIMEOUT = 20000;
const MAX_TEXT_LEN = 80;
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

async function fetchBinary(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout: TIMEOUT,
        maxRedirects: 5,
        maxContentLength: 10 * 1024 * 1024,
        headers: { 'User-Agent': UA, 'Accept': 'image/*,*/*' },
    });
    return {
        buffer: Buffer.from(res.data),
        contentType: (res.headers['content-type'] || '').toLowerCase(),
    };
}

/**
 * Extrait une URL d'image depuis une réponse JSON.
 */
function extractImageUrl(data) {
    const paths = [
        'image', 'url', 'image_url', 'result', 'result.url', 'result.image',
        'data.url', 'data.image',
    ];
    for (const p of paths) {
        const val = p.split('.').reduce((acc, k) => acc?.[k], data);
        if (typeof val === 'string' && val.startsWith('http')) return val;
    }
    if (typeof data === 'string' && data.startsWith('http')) return data;
    return null;
}

// ═══════════════════════════════════════
// PROVIDERS (fallback cascade)
// ═══════════════════════════════════════

async function fetchFromPopCat(text) {
    const url = `${POPCAT_API}?text=${encodeURIComponent(text)}`;
    console.log(`🏆 PopCat: ${url.substring(0, 80)}...`);

    const { buffer, contentType } = await fetchBinary(url);

    // Cas 1 : image binaire directe (le plus courant)
    if (contentType.startsWith('image/') && buffer.length > 500) {
        console.log(`✅ PopCat: image ${(buffer.length / 1024).toFixed(1)} KB`);
        return buffer;
    }

    // Cas 2 : JSON avec URL à re-télécharger
    if (contentType.includes('application/json') || contentType.includes('text/')) {
        let json;
        try { json = JSON.parse(buffer.toString('utf8')); }
        catch { throw new Error('Invalid JSON response'); }

        const imgUrl = extractImageUrl(json);
        if (!imgUrl) throw new Error('No image URL in JSON');

        const dl = await fetchBinary(imgUrl);
        if (dl.buffer.length < 500) throw new Error('Downloaded image too small');
        console.log(`✅ PopCat: image via URL (${(dl.buffer.length / 1024).toFixed(1)} KB)`);
        return dl.buffer;
    }

    throw new Error(`Unexpected content-type: ${contentType}`);
}

async function fetchFromMcGen(text) {
    // mcgen accepte: ?text=...&title=...&output=download
    const params = new URLSearchParams({
        text,
        title: 'Achievement',
        output: 'download',
    });
    const url = `${MCGEN_API}?${params.toString()}`;
    console.log(`🏆 mcgen: ${url.substring(0, 80)}...`);

    const { buffer, contentType } = await fetchBinary(url);
    if (!buffer || buffer.length < 500) throw new Error('mcgen: empty image');
    console.log(`✅ mcgen: image ${(buffer.length / 1024).toFixed(1)} KB`);
    return buffer;
}

const PROVIDERS = [
    { name: 'PopCat', fn: fetchFromPopCat },
    { name: 'mcgen', fn: fetchFromMcGen },
];

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'achievement',
    aliases: ['achieve', 'mcachievement', 'mcach'],
    category: 'maker',
    description: 'Generate a Minecraft-style achievement image',

    async execute({ sock, msg, args, jid }) {
        const from = jid || msg.key.remoteJid;

        // ─── Texte depuis args ou message cité ───
        let text = args.join(' ').trim();
        if (!text) {
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            if (quoted) {
                text = quoted.conversation || quoted.extendedTextMessage?.text || '';
            }
        }

        if (!text) {
            return sock.sendMessage(from, {
                text:
                    '🏆 *Minecraft Achievement Generator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.achievement <text>\n' +
                    'Or reply to a message with `.achievement`\n\n' +
                    '✨ *Examples:*\n' +
                    '.achievement Used the best API ever!\n' +
                    '.achievement Crafted a diamond sword\n\n' +
                    '💡 Generates a Minecraft-style achievement banner.\n' +
                    '⚡ _Zenitsu Achievement_',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (text.length > MAX_TEXT_LEN) text = text.substring(0, MAX_TEXT_LEN);

        try { await sock.sendMessage(from, { react: { text: '🏆', key: msg.key } }); } catch (_) {}

        // ═══════════════════
        // FALLBACK CASCADE
        // ═══════════════════
        let imageBuffer = null;
        let usedProvider = '';
        const errors = [];

        for (const provider of PROVIDERS) {
            try {
                imageBuffer = await provider.fn(text);
                usedProvider = provider.name;
                break;
            } catch (err) {
                console.warn(`⚠️ ${provider.name} failed: ${err.message}`);
                errors.push({ provider: provider.name, error: err.message });
            }
        }

        if (!imageBuffer) {
            console.error('❌ achievement: all providers failed');
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            const errLines = errors.map(e => `• ${e.provider}: ${e.error}`).join('\n');
            return sock.sendMessage(from, {
                text:
                    '❌ *Achievement generation failed*\n\n' +
                    'All sources failed:\n' +
                    `${errLines}\n\n` +
                    '⚡ _Try again in a moment._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // ENVOI DE L'IMAGE
        // ═══════════════════
        try {
            await sock.sendMessage(from, {
                image: imageBuffer,
                caption:
                    `🏆 *Achievement Unlocked!*\n\n` +
                    `📝 ${text}\n\n` +
                    `🔧 *Source:* ${usedProvider}\n` +
                    '⚡ _Zenitsu Achievement_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log(`✅ achievement sent via ${usedProvider}`);

        } catch (sendErr) {
            console.error('❌ achievement send error:', sendErr.message);
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(from, {
                text: `❌ *Failed to send image*\n\n${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};