//commands/sologo.js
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

const API_BASE = 'https://api.nexray.eu.cc/ai/sologo?prompt=';
const API_TIMEOUT = 60000;          // la génération peut prendre jusqu’à 60s
const MAX_PROMPT_LEN = 300;

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function cleanPrompt(p) {
    if (!p || typeof p !== 'string') return '';
    return p.replace(/\s+/g, ' ').trim().substring(0, MAX_PROMPT_LEN);
}

/**
 * Extrait et normalise les logos depuis la réponse de l'API.
 * Gère la structure { result: [ ... ] }.
 */
function extractLogos(data) {
    if (!data || data.status !== true) return [];
    let raw = [];
    if (Array.isArray(data.result)) raw = data.result;
    else if (data.result && typeof data.result === 'object') raw = [data.result];

    return raw
        .map((item) => ({
            thumbnail: item.thumbnail || '',
            title: item.title || 'Logo',
            desc: item.desc || '',
        }))
        .filter((item) => item.thumbnail.startsWith('http'));
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'sologo',
    aliases: ['logogen', 'sologoai', 'ailogo'],
    category: 'ai',

    async execute({ sock, msg, args, jid }) {
        const prompt = cleanPrompt(args.join(' '));

        // ─── Sans prompt → aide ───
        if (!prompt) {
            return sock.sendMessage(jid, {
                text:
                    '🎨 *Sologo AI Logo Generator*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.sologo <description>\n\n' +
                    '✨ *Examples:*\n' +
                    '.sologo Cybernova\n' +
                    '.sologo minimal fox tech logo\n' +
                    '.sologo luxury gold crown brand\n\n' +
                    '⏳ _Generation takes up to 60 seconds._\n' +
                    '📦 _All generated logos are sent as one album._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🎨', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🎨 *Generating logos...*\n\n' +
                    `📝 _${prompt}_\n\n` +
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
        let logos;
        try {
            const { data } = await axios.get(
                `${API_BASE}${encodeURIComponent(prompt)}`,
                { timeout: API_TIMEOUT }
            );

            logos = extractLogos(data);
            if (logos.length === 0) {
                throw new Error('No logos returned by the API');
            }
        } catch (err) {
            await deleteWait();
            console.error('❌ sologo API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            const isTimeout =
                err.code === 'ECONNABORTED' || /timeout/i.test(err.message || '');

            return sock.sendMessage(jid, {
                text: isTimeout
                    ? '❌ *Generation timed out*\n\nThe API took more than 60s to respond.\n\n⚡ Try again or simplify your prompt.'
                    : `❌ *Logo generation failed*\n\n${err.message}\n\n⚡ Try again in a moment.`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        // ═══════════════════
        // BUILD ALBUM MEDIA
        // ═══════════════════
        // On limite à 10 pour éviter les timeouts d’envoi sur Render.
        const MAX_ALBUM = 10;
        const selected = logos.slice(0, MAX_ALBUM);

        const albumMedia = selected.map((logo, i) => ({
            image: { url: logo.thumbnail },
            caption: `${i + 1}. ${logo.title}` +
                (logo.desc ? `\n_${logo.desc}_` : ''),
        }));

        const headerCaption =
            `🎨 *Sologo AI Logos*\n\n` +
            `📝 *Prompt:* ${prompt}\n` +
            `🖼️ *Logos:* ${selected.length}\n\n` +
            '⚡ _Generated by Zenitsu_';

        // ═══════════════════
        // SEND ALBUM
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                album: albumMedia,
                caption: headerCaption,
            }, { quoted: msg });
        } catch (albumErr) {
            // ⚠️ Fallback : envoi individuel si l’album n’est pas supporté
            console.warn('⚠️ Album send failed, falling back to individual images:', albumErr.message);

            try {
                await sock.sendMessage(jid, { text: headerCaption, contextInfo: STYLE }, { quoted: msg });
            } catch (_) {}

            for (let i = 0; i < selected.length; i++) {
                const logo = selected[i];
                try {
                    await sock.sendMessage(jid, {
                        image: { url: logo.thumbnail },
                        caption: `${i + 1}. ${logo.title}` + (logo.desc ? `\n_${logo.desc}_` : ''),
                    }, { quoted: i === 0 ? undefined : undefined });
                } catch (imgErr) {
                    console.warn(`⚠️ sologo image ${i + 1} failed:`, imgErr.message);
                }
                // petit délai pour ne pas saturer WhatsApp
                await new Promise((r) => setTimeout(r, 800));
            }
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};