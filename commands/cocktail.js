//commands/cocktail.js
const axios = require('axios');

const STYLE = {
    forwardingScore: 350,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 202,
    },
};

const API = 'https://www.thecocktaildb.com/api/json/v1/1/random.php';
const TIMEOUT = 20000;

module.exports = {
    name: 'cocktail',
    aliases: ['cocktail', 'drink', 'boisson'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        try { await sock.sendMessage(jid, { react: { text: '🍹', key: msg.key } }); } catch (_) {}

        try {
            const { data } = await axios.get(API, { timeout: TIMEOUT });
            const drink = data?.drinks?.[0];
            if (!drink) throw new Error('Aucun cocktail retourné');

            const ingredients = [];
            for (let i = 1; i <= 15; i++) {
                const ing = drink[`strIngredient${i}`];
                const measure = drink[`strMeasure${i}`];
                if (ing && ing.trim()) {
                    ingredients.push(`• ${measure ? measure.trim() + ' ' : ''}${ing.trim()}`);
                }
            }

            const text =
                `🍹 *${drink.strDrink}*\n\n` +
                `🏷️ *Catégorie:* ${drink.strCategory || 'Cocktail'}\n` +
                `🥂 *Type:* ${drink.strAlcoholic || 'Alcoolisé'}\n` +
                `🥃 *Verre:* ${drink.strGlass || 'Inconnu'}\n\n` +
                `📝 *Ingrédients:*\n${ingredients.join('\n')}\n\n` +
                `👨‍🍳 *Instructions:*\n${drink.strInstructions || 'Non fournies'}\n\n` +
                '⚡ _Zenitsu Cocktails_';

            if (drink.strDrinkThumb) {
                await sock.sendMessage(jid, {
                    image: { url: drink.strDrinkThumb },
                    caption: text,
                    contextInfo: STYLE,
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, { text, contextInfo: STYLE }, { quoted: msg });
            }

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            console.error('❌ cocktail error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text: `❌ *Impossible de récupérer un cocktail.*\n\n${err.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};