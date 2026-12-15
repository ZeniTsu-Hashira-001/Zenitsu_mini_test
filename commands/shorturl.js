//commands/shorturl.js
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

const API_TIMEOUT = 12000;
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(str) {
    try {
        const u = new URL(str);
        return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.');
    } catch {
        return false;
    }
}

function isShortUrl(str) {
    if (typeof str !== 'string') return false;
    if (!str.startsWith('http')) return false;
    return str.length < 250;
}

// ═══════════════════════════════════════
// PROVIDERS (fallback cascade)
// ═══════════════════════════════════════

const PROVIDERS = [
    // ─── 1. is.gd (JSON, très stable) ───
    {
        name: 'is.gd',
        fn: async (url) => {
            const { data } = await axios.get(
                `https://is.gd/create.php?format=json&url=${encodeURIComponent(url)}`,
                { timeout: API_TIMEOUT, headers: { 'User-Agent': UA } }
            );
            if (data?.shorturl) return data.shorturl;
            throw new Error(data?.errormessage || 'is.gd: no shorturl');
        },
    },

    // ─── 2. TinyURL (texte brut) ───
    {
        name: 'TinyURL',
        fn: async (url) => {
            const { data } = await axios.get(
                `https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`,
                { timeout: API_TIMEOUT, headers: { 'User-Agent': UA }, responseType: 'text' }
            );
            const short = (data || '').trim();
            if (short.startsWith('http')) return short;
            throw new Error('TinyURL: invalid response');
        },
    },

    // ─── 3. shrtcode (JSON, sans clé) ───
    {
        name: 'shrtcode',
        fn: async (url) => {
            const { data } = await axios.get(
                `https://api.shrtco.de/v2/shorten?url=${encodeURIComponent(url)}`,
                { timeout: API_TIMEOUT, headers: { 'User-Agent': UA } }
            );
            if (data?.ok && data?.result?.short_link) return data.result.short_link;
            throw new Error(data?.error || 'shrtcode: no short_link');
        },
    },

    // ─── 4. CleanUri (POST form-urlencoded) ───
    {
        name: 'CleanUri',
        fn: async (url) => {
            const body = new URLSearchParams({ url }).toString();
            const { data } = await axios.post(
                'https://cleanuri.com/api/v1/shorten',
                body,
                {
                    timeout: API_TIMEOUT,
                    headers: {
                        'User-Agent': UA,
                        'Content-Type': 'application/x-www-form-urlencoded',
                        Accept: 'application/json',
                    },
                }
            );
            if (data?.result_url) return data.result_url;
            throw new Error('CleanUri: no result_url');
        },
    },

    // ─── 5. 1pt (dernier recours) ───
    {
        name: '1pt',
        fn: async (url) => {
            const { data } = await axios.post(
                'https://csclub.uwaterloo.ca/~phthakka/1pt/addURL.php',
                new URLSearchParams({ url, short: '' }).toString(),
                {
                    timeout: API_TIMEOUT,
                    headers: {
                        'User-Agent': UA,
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                }
            );
            if (data?.short) return `https://1pt.co/${data.short}`;
            throw new Error('1pt: no short field');
        },
    },
];

// ═══════════════════════════════════════
// FALLBACK ORCHESTRATOR
// ═══════════════════════════════════════

async function shortenWithFallback(url) {
    const errors = [];

    for (const provider of PROVIDERS) {
        try {
            console.log(`🔗 shorturl: trying ${provider.name}...`);
            const short = await provider.fn(url);

            if (!isShortUrl(short)) {
                throw new Error('returned invalid short URL');
            }

            console.log(`✅ shorturl: ${provider.name} succeeded → ${short}`);
            return { short, provider: provider.name };

        } catch (err) {
            console.warn(`⚠️ shorturl: ${provider.name} failed → ${err.message}`);
            errors.push({ provider: provider.name, error: err.message });
        }
    }

    throw new Error(
        'All shorteners failed:\n' +
        errors.map((e) => `• ${e.provider}: ${e.error}`).join('\n')
    );
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'shorturl',
    aliases: ['shorten', 'urlshort', 'tinyurl', 'short'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const input = args.join(' ').trim();

        // ─── Sans argument → aide ───
        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '🔗 *URL Shortener*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.shorturl <url>\n\n' +
                    '✨ *Example:*\n' +
                    '.shorturl https://open.spotify.com/track/2kY1bCxkRIPz3qDgKAbQM6\n\n' +
                    '🛡️ *Fallback chain:*\n' +
                    'is.gd → TinyURL → shrtcode → CleanUri → 1pt\n\n' +
                    '💡 If one service is down, the next one is used automatically.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Validation URL ───
        if (!isValidUrl(input)) {
            return sock.sendMessage(jid, {
                text:
                    '⚠️ *Invalid URL*\n\n' +
                    'Please provide a valid http/https link.\n\n' +
                    '⚡ Example:\n' +
                    '.shorturl https://example.com/very/long/path',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🔗', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🔗 *Shortening URL...*\n\n' +
                    `📎 ${input.substring(0, 80)}${input.length > 80 ? '…' : ''}\n\n` +
                    '⏳ Trying providers...',
                contextInfo: STYLE,
            }, { quoted: msg });
            waitKey = waitMsg?.key;
        } catch (_) {}

        const deleteWait = async () => {
            if (!waitKey) return;
            try { await sock.sendMessage(jid, { delete: waitKey }); } catch (_) {}
        };

        // ═══════════════════
        // SHORTEN
        // ═══════════════════
        try {
            const result = await shortenWithFallback(input);

            await deleteWait();

            const replyText =
                '🔗 *URL Shortened*\n\n' +
                `📎 *Original:*\n${input}\n\n` +
                `✅ *Short:*\n${result.short}\n\n` +
                `🔧 *Provider:* ${result.provider}\n\n` +
                '⚡ _Zenitsu URL Shortener_';

            await sock.sendMessage(jid, {
                text: replyText,
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            await deleteWait();

            console.error('❌ shorturl error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            await sock.sendMessage(jid, {
                text:
                    '❌ *All shorteners failed*\n\n' +
                    'Every fallback provider returned an error.\n\n' +
                    '⚡ Try again in a moment, or use another link.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};