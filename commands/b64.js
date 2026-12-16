//commands/b64.js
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
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'b64',
    aliases: ['base64', 'b64encode', 'b64decode'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const mode = (args[0] || '').toLowerCase();
        const payload = args.slice(1).join(' ');

        if (!mode || !['encode', 'decode'].includes(mode) || !payload) {
            return sock.sendMessage(jid, {
                text:
                    '🔣 *Base64*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.b64 encode <texte>\n' +
                    '.b64 decode <base64>\n\n' +
                    '✨ *Exemples:*\n' +
                    '.b64 encode Hello World\n' +
                    '.b64 decode SGVsbG8gV29ybGQ=',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try {
            let result;
            if (mode === 'encode') {
                result = Buffer.from(payload, 'utf8').toString('base64');
            } else {
                // Nettoyer les espaces/retours à la ligne éventuels
                const clean = payload.replace(/\s+/g, '');
                result = Buffer.from(clean, 'base64').toString('utf8');
                if (!result || result.includes('�')) {
                    throw new Error('Base64 invalide');
                }
            }

            await sock.sendMessage(jid, {
                text:
                    `🔣 *Base64 (${mode})*\n\n` +
                    `📝 *Entrée:* ${payload}\n` +
                    `✅ *Résultat:*\n${result}\n\n` +
                    '⚡ _Zenitsu Tools_',
                contextInfo: STYLE,
            }, { quoted: msg });
        } catch (err) {
            await sock.sendMessage(jid, {
                text: `❌ *Erreur Base64*\n\n${err.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};