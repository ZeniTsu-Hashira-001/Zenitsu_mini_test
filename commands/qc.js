//commands/qc.js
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

const QC_BASE = 'https://sylphyy.xyz/tools/qc';
const DEFAULT_AVATAR = 'https://files.catbox.moe/wzdvq6.jpg';
const API_TIMEOUT = 20000;
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function normalizeJid(jid) {
    if (!jid) return '';
    const [user, server] = jid.split('@');
    return server ? `${user.split(':')[0]}@${server}` : user;
}

/**
 * Récupère l'URL de la photo de profil avec fallback IQ.
 * Retourne null si aucune PP n'est disponible.
 */
async function getProfilePicUrl(sock, jid) {
    const target = normalizeJid(jid);

    // 1. Méthode standard
    try {
        const url = await sock.profilePictureUrl(target, 'image');
        if (url && typeof url === 'string' && url.startsWith('http')) {
            return url;
        }
    } catch (err) {
        console.warn(`⚠️ qc: profilePictureUrl failed for ${target}: ${err.message}`);
    }

    // 2. Fallback IQ direct
    if (typeof sock.query !== 'function') return null;

    try {
        const result = await sock.query({
            tag: 'iq',
            attrs: {
                target,
                to: 's.whatsapp.net',
                type: 'get',
                xmlns: 'w:profile:picture',
            },
            content: [{ tag: 'picture', attrs: { type: 'image', query: 'url' } }],
        });

        const content = result?.content || [];
        const pictureNode = Array.isArray(content)
            ? content.find((n) => n?.tag === 'picture')
            : null;
        const url = pictureNode?.attrs?.url;

        if (url && typeof url === 'string' && url.startsWith('http')) {
            return url;
        }
    } catch (err) {
        console.warn(`⚠️ qc: IQ fallback failed for ${target}: ${err.message}`);
    }

    return null;
}

/**
 * Récupère le nom d'affichage d'un JID (pushName depuis le store si dispo,
 * sinon le numéro brut).
 */
function getDisplayName(sock, jid) {
    const target = normalizeJid(jid);

    // 1. pushName du store (si disponible)
    try {
        const store = sock.store || sock.ev?.store;
        const contact = store?.contacts?.[target];
        if (contact?.name) return contact.name;
        if (contact?.notify) return contact.notify;
    } catch (_) {}

    // 2. Fallback : numéro
    return target.split('@')[0] || 'User';
}

/**
 * Construit l'URL de l'API QC et télécharge l'image résultante.
 */
async function generateQcImage({ avatarUrl, text, name, type }) {
    const params = new URLSearchParams({
        avatar: avatarUrl,
        text,
        name,
        type,
    });

    const qcUrl = `${QC_BASE}?${params.toString()}&api_key=sylph-ebe16eb2`;
    console.log(`📸 qc: requesting ${qcUrl.substring(0, 120)}...`);

    const res = await axios.get(qcUrl, {
        responseType: 'arraybuffer',
        timeout: API_TIMEOUT,
        maxContentLength: 10 * 1024 * 1024,
        headers: { 'User-Agent': UA, Accept: 'image/*,*/*' },
    });

    const buffer = Buffer.from(res.data);
    if (!buffer || buffer.length < 500) {
        throw new Error('QC API returned an empty or invalid image');
    }

    const contentType = res.headers?.['content-type'] || 'image/png';
    if (!contentType.startsWith('image/')) {
        throw new Error(`QC API returned unexpected content-type: ${contentType}`);
    }

    return { buffer, qcUrl };
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'qc',
    aliases: ['quote', 'fakequote', 'waquote'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const raw = msg.message || {};

        // ─── Parsing des arguments ───
        let type = 'v2';
        let textParts = [...args];

        // Option type en premier argument : .qc v1 <texte> | .qc v2 <texte>
        if (textParts[0] && /^v[12]$/i.test(textParts[0])) {
            type = textParts[0].toLowerCase();
            textParts = textParts.slice(1);
        }

        // ─── Détection de la cible ───
        const ctx =
            raw.extendedTextMessage?.contextInfo ||
            raw.imageMessage?.contextInfo ||
            raw.videoMessage?.contextInfo ||
            raw.stickerMessage?.contextInfo ||
            null;

        let targetJid = null;

        // 1. Reply à un message → l'auteur du message cité
        if (ctx?.participant) {
            targetJid = ctx.participant;
        }

        // 2. Mention → le premier mentionné
        if (!targetJid && ctx?.mentionedJid?.length) {
            targetJid = ctx.mentionedJid[0];
        }

        // 3. Fallback → l'expéditeur lui-même
        if (!targetJid) {
            targetJid = msg.key.participant || msg.key.remoteJid;
        }

        // ─── Nettoyer le texte (retirer la mention du texte) ───
        let text = textParts.join(' ').trim();
        // Si l'utilisateur a écrit ".qc @user2 I'm Gay", retire "@user2" du texte
        if (targetJid && text.startsWith('@')) {
            const mentionToken = targetJid.split('@')[0];
            text = text.replace(new RegExp(`^@${mentionToken}\\s*`), '').trim();
        }

        // ─── Sans texte → aide ───
        if (!text) {
            return sock.sendMessage(jid, {
                text:
                    '📸 *Fake WhatsApp Quote*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.qc <text> (reply to a message)\n' +
                    '.qc @user <text>\n' +
                    '.qc v1 <text> (older style)\n' +
                    '.qc v2 <text> (default style)\n\n' +
                    '✨ *Example:*\n' +
                    '.qc I\'m Gay (reply to a message from user2)\n\n' +
                    '💡 Uses the target\'s profile picture.\n' +
                    '🖼️ Falls back to a blank avatar if unavailable.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📸', key: msg.key } }); } catch (_) {}

        // ─── Message d'attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text: '📸 *Generating quote image...*\n\n⏳ Please wait.',
                contextInfo: STYLE,
            }, { quoted: msg });
            waitKey = waitMsg?.key;
        } catch (_) {}

        const deleteWait = async () => {
            if (!waitKey) return;
            try { await sock.sendMessage(jid, { delete: waitKey }); } catch (_) {}
        };

        // ═══════════════════
        // RÉCUPÉRATION AVATAR + NOM
        // ═══════════════════
        let avatarUrl = DEFAULT_AVATAR;
        let name = 'User';

        try {
            const ppUrl = await getProfilePicUrl(sock, targetJid);
            if (ppUrl) {
                avatarUrl = ppUrl;
                console.log(`✅ qc: avatar found for ${targetJid}`);
            } else {
                console.log(`⚠️ qc: no avatar for ${targetJid}, using default`);
            }
        } catch (err) {
            console.warn(`⚠️ qc: avatar fetch error: ${err.message}`);
        }

        try {
            name = getDisplayName(sock, targetJid);
        } catch (_) {}

        // ═══════════════════
        // GÉNÉRATION DE L'IMAGE
        // ═══════════════════
        let buffer;
        try {
            const result = await generateQcImage({ avatarUrl, text, name, type });
            buffer = result.buffer;
        } catch (err) {
            await deleteWait();
            console.error('❌ qc generation error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Failed to generate quote image*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Try again or shorten your text.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        // ═══════════════════
        // ENVOI DE L'IMAGE
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                image: buffer,
                caption:
                    `📸 *Fake Quote (${type})*\n\n` +
                    `👤 *Target:* ${name}\n` +
                    `📝 *Text:* ${text.substring(0, 80)}${text.length > 80 ? '…' : ''}\n\n` +
                    '⚡ _Zenitsu Quote Generator_',
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (sendErr) {
            console.error('❌ qc send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text:
                    '❌ *Failed to send image*\n\n' +
                    `${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};