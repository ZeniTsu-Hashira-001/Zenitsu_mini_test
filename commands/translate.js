//commands/translate.js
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

const MAX_TEXT_LENGTH = 1000; // caractères max par requête
const REQUEST_TIMEOUT = 15000; // ms

// ═══════════════════════════════════════
// UTILITAIRES
// ═══════════════════════════════════════

function normalizeLang(code) {
    if (!code) return 'auto';
    return code.toLowerCase().trim().split(/[-_]/)[0]; // 'en-US' → 'en'
}

function validateText(text) {
    if (!text || typeof text !== 'string') return null;
    const t = text.trim();
    if (t.length < 1) return null;
    if (t.length > MAX_TEXT_LENGTH) {
        return t.substring(0, MAX_TEXT_LENGTH) + '…';
    }
    return t;
}

// ═══════════════════════════════════════
// API 1 : GOOGLE GTX (gratuit, non officiel)
// ═══════════════════════════════════════

async function translateWithGoogle(text, from, to) {
    const params = new URLSearchParams({
        client: 'gtx',
        sl: from === 'auto' ? 'auto' : from,
        tl: to,
        dt: 't',
        q: text,
    });

    const { data } = await axios.get(
        `https://translate.googleapis.com/translate_a/single?${params.toString()}`,
        { timeout: REQUEST_TIMEOUT }
    );

    // Structure: [ [ [translated, original, ...], ... ], ... ]
    if (!Array.isArray(data) || !Array.isArray(data[0])) {
        throw new Error('Google: unexpected response structure');
    }

    const translated = data[0]
        .filter((seg) => Array.isArray(seg) && typeof seg[0] === 'string')
        .map((seg) => seg[0])
        .join('');

    if (!translated) throw new Error('Google: empty translation');

    const detectedSource = data[2] || from || 'auto';

    return {
        text: translated,
        source: detectedSource,
        provider: 'Google',
    };
}

// ═══════════════════════════════════════
// API 2 : MYMEMORY (officielle, anonyme)
// ═══════════════════════════════════════

async function translateWithMyMemory(text, from, to) {
    // MyMemory attend un langpair "source|target"
    // et limite q à 500 bytes → on tronque si nécessaire
    let q = text;
    if (Buffer.byteLength(q, 'utf8') > 500) {
        // Coupe proprement sur des caractères complets
        q = q.substring(0, 450);
    }

    const langpair = `${from === 'auto' ? 'auto' : from}|${to}`;
    const params = new URLSearchParams({
        q,
        langpair,
        mt: '1',
    });

    const { data } = await axios.get(
        `https://api.mymemory.translated.net/get?${params.toString()}`,
        { timeout: REQUEST_TIMEOUT }
    );

    if (!data?.responseData?.translatedText) {
        throw new Error('MyMemory: no translation returned');
    }

    const translated = data.responseData.translatedText;

    // MyMemory renvoie parfois "MYMEMORY WARNING: ..." en cas de quota
    if (/^MYMEMORY WARNING/i.test(translated)) {
        throw new Error('MyMemory: quota exceeded');
    }

    // La source détectée peut être dans responseData.detectedLanguage
    const detectedSource =
        data.responseData.detectedLanguage || data.responseData.match || from || 'auto';

    return {
        text: translated,
        source: detectedSource,
        provider: 'MyMemory',
    };
}

// ═══════════════════════════════════════
// API 3 : POPCAT (secours)
// ═══════════════════════════════════════

async function translateWithPopCat(text, from, to) {
    // L'endpoint PopCat ne prend pas de "from" dans l'URL fournie.
    // On ignore donc from (détection côté serveur) et on passe juste "to" + "text".
    const params = new URLSearchParams({
        to,
        text,
    });

    const { data } = await axios.get(
        `https://api.popcat.xyz/v2/translate?${params.toString()}`,
        { timeout: REQUEST_TIMEOUT }
    );

    if (data?.error === true) {
        throw new Error(`PopCat: ${data?.message || 'unknown error'}`);
    }

    const translated = data?.message?.translated;
    if (!translated) throw new Error('PopCat: empty translation');

    return {
        text: translated,
        source: from || 'auto',
        provider: 'PopCat',
    };
}

// ═══════════════════════════════════════
// ORCHESTRATEUR DE FALLBACK
// ═══════════════════════════════════════

const PROVIDERS = [
    { name: 'Google', fn: translateWithGoogle },
    { name: 'MyMemory', fn: translateWithMyMemory },
    { name: 'PopCat', fn: translateWithPopCat },
];

async function translateText(text, from, to) {
    const errors = [];

    for (const provider of PROVIDERS) {
        try {
            console.log(`🌐 translate: trying ${provider.name}...`);
            const result = await provider.fn(text, from, to);
            console.log(`✅ translate: ${provider.name} succeeded`);
            return result;
        } catch (err) {
            console.warn(`⚠️ translate: ${provider.name} failed → ${err.message}`);
            errors.push({ provider: provider.name, error: err.message });
        }
    }

    // Toutes les APIs ont échoué
    throw new Error(
        'All translation providers failed:\n' +
        errors.map((e) => `• ${e.provider}: ${e.error}`).join('\n')
    );
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'translate',
    aliases: ['tr', 'trad', 'traduire'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        // ─── Sans argument → aide ───
        if (!args.length) {
            return sock.sendMessage(jid, {
                text:
                    '🌐 *Translator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.translate [source] <target> <text>\n' +
                    '.translate <target> <text>\n' +
                    '.translate (reply to a message with: .translate <target>)\n\n' +
                    '✨ *Examples:*\n' +
                    '.translate fr Hello world\n' +
                    '.translate en es Bonjour le monde\n' +
                    '.translate fr (reply to a message)\n\n' +
                    '💡 *Source* is optional (auto-detected).\n' +
                    '📌 *Target* must be a language code (fr, en, es, de, ar, …).',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        let from = 'auto';
        let to = null;
        let rawText = null;

        // ─── Cas 1 : reply à un message ───
        const quoted =
            msg.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
            msg.message?.imageMessage?.contextInfo?.quotedMessage ||
            msg.message?.videoMessage?.contextInfo?.quotedMessage;

        if (quoted) {
            // Si reply, le premier arg est la langue cible (ou source+cible)
            const quotedText = quoted.conversation || quoted.extendedTextMessage?.text || '';

            if (args.length === 1) {
                // .translate fr (reply)
                to = normalizeLang(args[0]);
                rawText = quotedText;
            } else if (args.length >= 2) {
                // .translate en fr (reply)
                from = normalizeLang(args[0]);
                to = normalizeLang(args[1]);
                rawText = quotedText;
            }
        } else {
            // ─── Cas 2 : texte direct ───
            if (args.length === 1) {
                // Pas assez d'args (juste la langue cible, pas de texte)
                return sock.sendMessage(jid, {
                    text: '⚠️ *No text to translate*\n\nUsage: .translate <target> <text>',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            // Détection heuristique : le 1er arg est-il une langue ou du texte ?
            const first = args[0];
            const isLangCode = /^[a-z]{2}(-[a-z]{2,4})?$/i.test(first);

            if (args.length >= 3 && isLangCode && /^[a-z]{2}(-[a-z]{2,4})?$/i.test(args[1])) {
                // .translate en fr <text>  → source explicite
                from = normalizeLang(first);
                to = normalizeLang(args[1]);
                rawText = args.slice(2).join(' ');
            } else if (isLangCode) {
                // .translate fr <text>  → source auto
                to = normalizeLang(first);
                rawText = args.slice(1).join(' ');
            } else {
                // Pas de code langue reconnu → on suppose target = 'en' par défaut ?
                // Mieux : renvoyer une aide claire.
                return sock.sendMessage(jid, {
                    text:
                        '⚠️ *Target language missing*\n\n' +
                        'Usage: .translate <target> <text>\n' +
                        'Example: .translate fr Hello world',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
        }

        // ─── Validation du texte ───
        const text = validateText(rawText);
        if (!text) {
            return sock.sendMessage(jid, {
                text: '⚠️ *Empty text*\n\nNothing to translate.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Validation de la langue cible ───
        if (!to || to.length < 2) {
            return sock.sendMessage(jid, {
                text: '⚠️ *Invalid target language*',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Réaction ───
        try { await sock.sendMessage(jid, { react: { text: '🌐', key: msg.key } }); } catch (_) {}

        // ─── Traduction avec fallback ───
        try {
            const result = await translateText(text, from, to);

            const direction =
                result.source && result.source !== 'auto'
                    ? `${result.source.toUpperCase()} → ${to.toUpperCase()}`
                    : `AUTO → ${to.toUpperCase()}`;

            const reply =
                `🌐 *Translation*\n\n` +
                `🔤 *Direction:* ${direction}\n` +
                `🔧 *Provider:* ${result.provider}\n\n` +
                `📝 *Original:*\n${text}\n\n` +
                `✅ *Translated:*\n${result.text}\n\n` +
                '⚡ _Zenitsu Translator_';

            await sock.sendMessage(jid, {
                text: reply,
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            console.error('❌ translate error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            await sock.sendMessage(jid, {
                text:
                    '❌ *Translation failed*\n\n' +
                    'All providers are unavailable right now.\n\n' +
                    '⚡ Try again in a moment.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};