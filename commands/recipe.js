//commands/recipe.js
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

const API = 'https://www.themealdb.com/api/json/v1/1/random.php';
const TIMEOUT = 20000;

module.exports = {
    name: 'recipe',
    aliases: ['recette', 'meal', 'food'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        try { await sock.sendMessage(jid, { react: { text: '🍲', key: msg.key } }); } catch (_) {}

        try {
            const { data } = await axios.get(API, { timeout: TIMEOUT });
            const meal = data?.meals?.[0];
            if (!meal) throw new Error('Aucune recette retournée');

            // Ingrédients
            const ingredients = [];
            for (let i = 1; i <= 20; i++) {
                const ing = meal[`strIngredient${i}`];
                const measure = meal[`strMeasure${i}`];
                if (ing && ing.trim()) {
                    ingredients.push(`• ${measure ? measure.trim() + ' ' : ''}${ing.trim()}`);
                }
            }

            const text =
                `🍲 *${meal.strMeal}*\n\n` +
                `🌍 *Origine:* ${meal.strArea || 'Inconnue'}\n` +
                `🏷️ *Catégorie:* ${meal.strCategory || 'Plat'}\n\n` +
                `📝 *Ingrédients:*\n${ingredients.join('\n')}\n\n` +
                `👨‍🍳 *Instructions:*\n${(meal.strInstructions || '').substring(0, 800)}${(meal.strInstructions || '').length > 800 ? '…' : ''}\n\n` +
                `🔗 *Source:* ${meal.strSource || meal.strYoutube || 'TheMealDB'}\n\n` +
                '⚡ _Zenitsu Recipes_';

            if (meal.strMealThumb) {
                await sock.sendMessage(jid, {
                    image: { url: meal.strMealThumb },
                    caption: text,
                    contextInfo: STYLE,
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, { text, contextInfo: STYLE }, { quoted: msg });
            }

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            console.error('❌ recipe error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text: `❌ *Impossible de récupérer une recette.*\n\n${err.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};