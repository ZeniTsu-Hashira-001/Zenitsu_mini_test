//commands/freefireprofile.js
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

const API_BASE = 'https://apis.davidcyriltech.my.id/freefire/profile';
const API_TIMEOUT = 30000;
const DEFAULT_REGION = 'IND';
const DEFAULT_OB = 'OB54';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function cleanNickname(nick) {
    if (!nick || typeof nick !== 'string') return 'Unknown';
    return nick.replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Unknown';
}

function formatTimestamp(ts) {
    if (!ts) return 'N/A';
    const n = parseInt(ts, 10);
    if (!n || n <= 0) return 'N/A';
    try {
        return new Date(n * 1000).toISOString().replace('T', ' ').substring(0, 16) + ' UTC';
    } catch {
        return 'N/A';
    }
}

function isValidUid(uid) {
    return /^\d{6,15}$/.test(uid);
}

// ═══════════════════��═══════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'freefireprofile',
    aliases: ['ffprofile', 'ffp', 'ffinfo'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        // ─── Args: uid [region] [ob] ───
        const uid = (args[0] || '').trim();
        const region = (args[1] || DEFAULT_REGION).trim().toUpperCase();
        const ob = (args[2] || DEFAULT_OB).trim().toUpperCase();

        if (!uid) {
            return sock.sendMessage(jid, {
                text:
                    '🔥 *Free Fire Profile Lookup*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.freefireprofile <uid> [region] [ob]\n\n' +
                    '✨ *Examples:*\n' +
                    '.freefireprofile 4273847547\n' +
                    '.freefireprofile 4273847547 IND OB54\n' +
                    '.freefireprofile 4273847547 BD OB54\n\n' +
                    `💡 Default region: ${DEFAULT_REGION} | Default OB: ${DEFAULT_OB}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (!isValidUid(uid)) {
            return sock.sendMessage(jid, {
                text:
                    '⚠️ *Invalid UID*\n\n' +
                    'UID must be 6-15 digits.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🔥', key: msg.key } }); } catch (_) {}

        // ─── Message d’attente ───
        let waitKey = null;
        try {
            const waitMsg = await sock.sendMessage(jid, {
                text:
                    '🔥 *Fetching Free Fire profile...*\n\n' +
                    `👤 UID: ${uid}\n🌍 Region: ${region}\n\n⏳ Please wait.`,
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
        let profile;
        try {
            const url =
                `${API_BASE}?uid=${encodeURIComponent(uid)}` +
                `&region=${encodeURIComponent(region)}` +
                `&ob=${encodeURIComponent(ob)}`;

            const { data } = await axios.get(url, { timeout: API_TIMEOUT });

            if (!data || data.success !== true || data.status !== 200) {
                throw new Error(data?.message || 'Profile not found');
            }

            if (!data.result) throw new Error('No profile data in response');
            profile = data.result;
        } catch (err) {
            await deleteWait();
            console.error('❌ freefireprofile API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Profile lookup failed*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Check the UID and region, then try again.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        await deleteWait();

        // ═══════════════════
        // BUILD CAPTION
        // ═══════════════════
        const nickname = cleanNickname(profile.nickname);
        const equippedChar = profile.equipped?.character || profile.raw?.equippedCharacter || null;

        const lines = [
            '🔥 *Free Fire Profile*',
            '',
            `👤 *Nickname:* ${nickname}`,
            `🆔 *UID:* ${profile.uid || uid}`,
            `🌍 *Region:* ${profile.region || region}`,
            `⭐ *Level:* ${profile.level ?? 'N/A'}`,
            `✨ *EXP:* ${profile.exp ?? 'N/A'}`,
            `❤️ *Likes:* ${profile.likes ?? 'N/A'}`,
            `🏆 *Rank:* ${profile.rank ?? 'N/A'}`,
            `📊 *Ranking Points:* ${profile.rankingPoints ?? 'N/A'}`,
            `🎖️ *CS Rank:* ${profile.csRank ?? 'N/A'}`,
            `👑 *Elite Pass:* ${profile.hasElitePass ? '✅ Yes' : '❌ No'}`,
            equippedChar ? `🎭 *Equipped Character:* ${equippedChar.name || 'N/A'}` : '',
            '',
            `📅 *Created:* ${formatTimestamp(profile.createAt)}`,
            `🕒 *Last Login:* ${formatTimestamp(profile.lastLoginAt)}`,
            '',
            '⚡ _Zenitsu Free Fire Lookup_',
        ].filter(Boolean);

        const caption = lines.join('\n');

        // ═══════════════════
        // SEND (with avatar if available)
        // ═══════════════════
        try {
            if (profile.avatarUrl && profile.avatarUrl.startsWith('http')) {
                await sock.sendMessage(jid, {
                    image: { url: profile.avatarUrl },
                    caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, {
                    text: caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log(`✅ freefireprofile: ${nickname} (${uid})`);

        } catch (sendErr) {
            console.error('❌ freefireprofile send error:', sendErr.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            // Fallback texte sans image
            try {
                await sock.sendMessage(jid, {
                    text: caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            } catch (_) {}
        }
    },
};