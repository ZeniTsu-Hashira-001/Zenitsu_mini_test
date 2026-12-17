//commands/fancy2.js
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

const API_V1 = 'https://api.princetechn.com/api/tools/fancy';
const API_V2 = 'https://api.princetechn.com/api/tools/fancyv2';
const API_KEY = 'prince';
const TIMEOUT = 20000;
const SEARCH_TTL = 5 * 60 * 1000;
const MAX_RESULT_LEN = 100;      // tronque les styles trop longs (zalgo, etc.)
const MAX_DISPLAY = 100;         // limite d'affichage dans un message

const activeSearches = new Map(); // sender → { results, originalText, timestamp }

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function trimResult(text) {
    if (!text) return '';
    if (text.length <= MAX_RESULT_LEN) return text;
    return text.substring(0, MAX_RESULT_LEN) + '…';
}

/**
 * Appelle l'API PrinceTech (v2 par défaut, v1 en secours).
 */
async function fetchFancy(text, version = 'v2') {
    const base = version === 'v1' ? API_V1 : API_V2;
    const url = `${base}?apikey=${API_KEY}&text=${encodeURIComponent(text)}`;

    const { data } = await axios.get(url, {
        timeout: TIMEOUT,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
            'Accept': 'application/json',
        },
    });

    if (!data?.success || !Array.isArray(data.results)) {
        throw new Error('Invalid response from PrinceTech');
    }

    return data.results
        .filter(r => r && typeof r.result === 'string' && r.result.length > 0)
        .map(r => ({ name: r.name || 'Style', result: r.result }));
}

/**
 * Déduplique les résultats identiques et retire ceux qui n'ont aucun effet
 * (result === originalText). Les styles "invisibles" (strikethrough via
 * combining chars) restent affichés car ils produisent un rendu différent
 * dans WhatsApp, même si le JSON les montre comme identiques.
 */
function cleanResults(results, originalText) {
    const seen = new Set();
    const out = [];
    for (const item of results) {
        const key = item.result;
        if (seen.has(key)) continue;
        seen.add(key);
        // Skip si le résultat est identique au texte entré (style cassé)
        if (item.result === originalText) continue;
        out.push(item);
    }
    return out;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'fancy2',
    aliases: ['fancy', 'fancystyle', 'style', 'textstyle'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const sender = msg.key.participant || msg.key.remoteJid;
        const input = args.join(' ').trim();

        // ─── Sans argument → aide ───
        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '🎨 *Fancy Text Generator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.fancy2 <text>       — generate styles\n' +
                    '.fancy2 <number>     — pick a style\n\n' +
                    '✨ *Examples:*\n' +
                    '.fancy2 Zenitsu\n' +
                    '.fancy2 3\n' +
                    '.fancy2 42\n\n' +
                    '💡 Up to 100+ fancy variants per text.\n' +
                    '📌 After generating, reply with a number to select.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // SÉLECTION PAR NUMÉRO
        // ═══════════════════
        const numMatch = input.match(/^(\d+)$/);
        if (numMatch) {
            const idx = parseInt(numMatch[1], 10) - 1;
            const stored = activeSearches.get(sender);

            if (!stored?.results?.length) {
                return sock.sendMessage(jid, {
                    text:
                        '⚠️ *No active search*\n\n' +
                        'Use `.fancy2 <text>` first to generate styles.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            if (Date.now() - stored.timestamp > SEARCH_TTL) {
                activeSearches.delete(sender);
                return sock.sendMessage(jid, {
                    text: '⚠️ *Search expired*\n\nPlease generate again.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            if (idx < 0 || idx >= stored.results.length) {
                return sock.sendMessage(jid, {
                    text: `⚠️ *Invalid number*\n\nChoose between 1 and ${stored.results.length}.`,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            const selected = stored.results[idx];

            try { await sock.sendMessage(jid, { react: { text: '✨', key: msg.key } }); } catch (_) {}

            await sock.sendMessage(jid, {
                text:
                    `🎨 *${selected.name}*\n\n` +
                    `${selected.result}\n\n` +
                    `📎 *Original:* ${stored.originalText}\n\n` +
                    '⚡ _Zenitsu Fancy Text_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            return;
        }

        // ═══════════════════
        // RECHERCHE
        // ═══════════════════
        try { await sock.sendMessage(jid, { react: { text: '🎨', key: msg.key } }); } catch (_) {}

        let results;
        let usedApi = 'fancyv2';

        // ─── Tentative v2 ───
        try {
            console.log('🎨 fancy2: trying v2...');
            results = await fetchFancy(input, 'v2');
        } catch (err) {
            console.warn(`⚠️ fancy2 v2 failed: ${err.message}`);
            // ─── Fallback v1 ───
            try {
                console.log('🎨 fancy2: trying v1 (fallback)...');
                results = await fetchFancy(input, 'v1');
                usedApi = 'fancy (v1)';
            } catch (err2) {
                console.error('❌ fancy2 all APIs failed:', err2.message);
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                return sock.sendMessage(jid, {
                    text:
                        '❌ *Fancy text generation failed*\n\n' +
                        `${err2.message}\n\n` +
                        '⚡ Try again in a moment.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
        }

        // ─── Nettoyage ───
        const cleaned = cleanResults(results, input);

        if (cleaned.length === 0) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *No styles available*\n\n' +
                    'Try a different text (no special chars).',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Stockage pour la sélection ───
        activeSearches.set(sender, {
            results: cleaned,
            originalText: input,
            timestamp: Date.now(),
        });

        // ═══════════════════
        // LISTE DES RÉSULTATS
        // ═══════════════════
        const total = cleaned.length;
        const displayed = cleaned.slice(0, MAX_DISPLAY);

        let listText =
            `🎨 *Fancy Text — "${input}"*\n\n` +
            `📊 ${total} style(s) generated via ${usedApi}\n\n`;

        for (let i = 0; i < displayed.length; i++) {
            const item = displayed[i];
            const preview = trimResult(item.result);
            listText += `*${i + 1}.* ${preview}\n`;
        }

        if (total > MAX_DISPLAY) {
            listText +=
                `\n_... and ${total - MAX_DISPLAY} more styles stored._\n` +
                `_You can still select any number up to ${total}._\n`;
        }

        listText +=
            `\n📌 *Select:* .fancy2 <number>\n` +
            `⏳ *Expires:* 5 minutes\n\n` +
            '⚡ _Zenitsu Fancy Text_';

        // WhatsApp limite ~65536 chars, mais on split si nécessaire
        if (listText.length > 40000) {
            // Fallback : on montre seulement 50
            const shortList = cleaned.slice(0, 50);
            listText = `🎨 *Fancy Text — "${input}"*\n\n📊 ${total} styles (showing first 50)\n\n`;
            for (let i = 0; i < shortList.length; i++) {
                listText += `*${i + 1}.* ${trimResult(shortList[i].result)}\n`;
            }
            listText +=
                `\n_${total - 50} more styles stored._\n` +
                `📌 *Select:* .fancy2 <number>\n` +
                `⏳ *Expires:* 5 minutes\n\n` +
                '⚡ _Zenitsu Fancy Text_';
        }

        try {
            await sock.sendMessage(jid, {
                text: listText,
                contextInfo: STYLE,
            }, { quoted: msg });
            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
        } catch (sendErr) {
            console.error('❌ fancy2 send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text: `❌ *Failed to send list*\n\n${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Nettoyage auto ───
        setTimeout(() => {
            const stored = activeSearches.get(sender);
            if (stored && Date.now() - stored.timestamp >= SEARCH_TTL) {
                activeSearches.delete(sender);
            }
        }, SEARCH_TTL + 1000);
    },
};