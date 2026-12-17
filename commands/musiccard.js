//commands/musiccard.js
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

const API_BASE = 'https://api.nexray.eu.cc/canvas/musiccard';
const TIMEOUT = 30000;
const DEFAULT_IMAGE = 'https://files.catbox.moe/gox2qj.jpg'; // fallback si pas d'image
const MAX_TITLE_LEN = 60;
const MAX_AUTHOR_LEN = 40;

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(str) {
    try {
        const u = new URL(str);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch { return false; }
}

function truncate(str, max) {
    if (!str) return '';
    const s = String(str).trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/**
 * Parse les arguments au format: name|author|image_url
 * Supporte les espaces dans chaque champ.
 */
function parseArgs(input) {
    const parts = input.split('|').map(p => p.trim());

    if (parts.length < 3) {
        return { error: 'Format attendu: name|author|image_url' };
    }

    const name = truncate(parts[0], MAX_TITLE_LEN);
    const author = truncate(parts[1], MAX_AUTHOR_LEN);
    const imageUrl = parts[2];

    if (!name || !author) {
        return { error: 'Le nom et l\'auteur ne peuvent pas être vides.' };
    }

    if (!isValidUrl(imageUrl)) {
        return { error: 'L\'URL de l\'image est invalide.' };
    }

    return { name, author, imageUrl };
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'musiccard',
    aliases: ['spotifycard', 'musicc', 'cardmusic'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const input = args.join(' ').trim();

        // ─── Sans argument → aide ───
        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '🎵 *Music Card Generator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.musiccard <titre>|<auteur>|<url_image>\n\n' +
                    '✨ *Examples:*\n' +
                    '.musiccard Shape of You|Ed Sheeran|https://files.catbox.moe/gox2qj.jpg\n' +
                    '.musiccard Montagem Noche|Scythermane|https://i.imgur.com/xxxx.jpg\n\n' +
                    '💡 Génère une carte style Spotify/iOS.\n' +
                    '📌 Les 3 champs sont obligatoires, séparés par `|`.\n' +
                    '🖼️ L\'URL doit pointer vers une image (JPG/PNG).',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Parsing ───
        const parsed = parseArgs(input);
        if (parsed.error) {
            return sock.sendMessage(jid, {
                text: `⚠️ *Erreur de format*\n\n${parsed.error}\n\nExemple:\n.musiccard Titre|Auteur|https://...`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const { name, author, imageUrl } = parsed;

        try { await sock.sendMessage(jid, { react: { text: '🎵', key: msg.key } }); } catch (_) {}

        // ─── Message d'attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🎵 *Génération de la carte...*\n\n' +
                    `🎶 ${name}\n` +
                    `🎤 ${author}\n\n` +
                    '⏳ _Veuillez patienter..._',
                contextInfo: STYLE,
            }, { quoted: msg });
            waitKey = waitMsg?.key;
        } catch (_) {}

        const deleteWait = async () => {
            if (!waitKey) return;
            try { await sock.sendMessage(jid, { delete: waitKey }); } catch (_) {}
        };

        // ═══════════════════
        // APPEL API
        // ═══════════════════
        let imageBuffer = null;

        try {
            const params = new URLSearchParams({
                judul: name,
                nama: author,
                image_url: imageUrl,
            });

            const apiUrl = `${API_BASE}?${params.toString()}`;
            console.log(`🎵 musiccard: fetching ${apiUrl.substring(0, 120)}...`);

            const res = await axios.get(apiUrl, {
                responseType: 'arraybuffer',
                timeout: TIMEOUT,
                maxContentLength: 20 * 1024 * 1024,
                headers: {
                    'User-Agent':
                        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                        '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    'Accept': 'image/*,*/*',
                },
            });

            imageBuffer = Buffer.from(res.data);

            if (!imageBuffer || imageBuffer.length < 500) {
                throw new Error('Réponse trop petite ou vide');
            }

            const contentType = res.headers?.['content-type'] || '';
            if (!contentType.startsWith('image/')) {
                throw new Error(`Type de contenu inattendu: ${contentType}`);
            }

            console.log(`✅ musiccard: image ${(imageBuffer.length / 1024).toFixed(1)} KB`);

        } catch (err) {
            await deleteWait();
            console.error('❌ musiccard API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Échec de la génération de la carte*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Vérifie que l\'URL de l\'image est accessible publiquement et réessaie.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        // ═══════════════════
        // ENVOI DE L'IMAGE
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                image: imageBuffer,
                caption:
                    `🎵 *Music Card*\n\n` +
                    `🎶 *Titre:* ${name}\n` +
                    `🎤 *Auteur:* ${author}\n\n` +
                    '⚡ _Zenitsu Music Card_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log('✅ musiccard: image sent');

        } catch (sendErr) {
            console.error('❌ musiccard send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text: `❌ *Échec de l'envoi de l'image*\n\n${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};