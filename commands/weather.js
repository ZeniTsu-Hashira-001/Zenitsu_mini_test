//commands/weather.js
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

const GEO_API = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_API = 'https://api.open-meteo.com/v1/forecast';
const WTTR_JSON = 'https://wttr.in';
const WTTR_PNG = 'https://wttr.in';
const TIMEOUT = 20000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';

// Codes météo WMO → texte + emoji (simplifié)
const WMO = {
    0: ['☀️', 'Ciel dégagé'], 1: ['🌤️', 'Plutôt dégagé'], 2: ['⛅', 'Partiellement nuageux'],
    3: ['☁️', 'Couvert'], 45: ['🌫️', 'Brouillard'], 48: ['🌫️', 'Brouillard givrant'],
    51: ['🌦️', 'Bruine légère'], 53: ['🌦️', 'Bruine'], 55: ['🌧️', 'Bruine dense'],
    61: ['🌦️', 'Pluie légère'], 63: ['🌧️', 'Pluie'], 65: ['🌧️', 'Pluie forte'],
    71: ['🌨️', 'Neige légère'], 73: ['❄️', 'Neige'], 75: ['❄️', 'Neige forte'],
    80: ['🌦️', 'Averses'], 81: ['🌧️', 'Averses'], 82: ['⛈️', 'Averses violentes'],
    95: ['⛈️', 'Orage'], 96: ['⛈️', 'Orage avec grêle'], 99: ['⛈️', 'Orage violent'],
};

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function weatherLabel(code) {
    const w = WMO[code];
    return w ? `${w[0]} ${w[1]}` : `🌡️ Code ${code}`;
}

async function geocodeCity(city) {
    const { data } = await axios.get(GEO_API, {
        params: { name: city, count: 1, language: 'fr', format: 'json' },
        timeout: TIMEOUT,
        headers: { 'User-Agent': UA },
    });
    const r = data?.results?.[0];
    if (!r) throw new Error(`Ville introuvable : ${city}`);
    return {
        name: r.name,
        country: r.country,
        lat: r.latitude,
        lon: r.longitude,
    };
}

async function fetchOpenMeteo(lat, lon) {
    const { data } = await axios.get(WEATHER_API, {
        params: {
            latitude: lat,
            longitude: lon,
            current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m',
            daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
            timezone: 'auto',
            forecast_days: 5,
        },
        timeout: TIMEOUT,
        headers: { 'User-Agent': UA },
    });
    return data;
}

async function fetchWttrJson(city) {
    const { data } = await axios.get(`${WTTR_JSON}/${encodeURIComponent(city)}?format=j1`, {
        timeout: TIMEOUT,
        headers: { 'User-Agent': UA },
    });
    return data;
}

async function fetchWttrPng(city) {
    const res = await axios.get(`${WTTR_PNG}/${encodeURIComponent(city)}_0tqp_lang=fr.png`, {
        responseType: 'arraybuffer',
        timeout: TIMEOUT,
        headers: { 'User-Agent': UA },
    });
    return Buffer.from(res.data);
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'weather',
    aliases: ['meteo', 'météo', 'temps'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const city = args.join(' ').trim();
        if (!city) {
            return sock.sendMessage(jid, {
                text:
                    '⛅ *Météo*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.weather <ville>\n\n' +
                    '✨ *Exemples:*\n' +
                    '.weather Paris\n' +
                    '.weather Tokyo\n' +
                    '.weather Port-au-Prince',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '⛅', key: msg.key } }); } catch (_) {}

        let data, source, geo;

        // ─── Tentative Open-Meteo ───
        try {
            geo = await geocodeCity(city);
            data = await fetchOpenMeteo(geo.lat, geo.lon);
            source = 'Open-Meteo';
        } catch (err) {
            console.warn('⚠️ Open-Meteo failed:', err.message);
            // ─── Fallback wttr.in JSON ───
            try {
                const wttr = await fetchWttrJson(city);
                const current = wttr.current_condition?.[0];
                const area = wttr.nearest_area?.[0];
                if (!current || !area) throw new Error('wttr.in: données incomplètes');

                const temp = parseInt(current.temp_C, 10);
                const feels = parseInt(current.FeelsLikeC, 10);
                const humidity = parseInt(current.humidity, 10);
                const wind = parseInt(current.windspeedKmph, 10);
                const code = parseInt(current.weatherCode, 10);

                let text =
                    `⛅ *Météo — ${area.areaName?.[0]?.value}, ${area.country?.[0]?.value}*\n\n` +
                    `${weatherLabel(code)}\n` +
                    `🌡️ *Température:* ${temp}°C (ressenti ${feels}°C)\n` +
                    `💧 *Humidité:* ${humidity}%\n` +
                    `💨 *Vent:* ${wind} km/h\n\n` +
                    `🔧 *Source:* wttr.in\n` +
                    `⚡ _Zenitsu Weather_`;

                await sock.sendMessage(jid, { text, contextInfo: STYLE }, { quoted: msg });
                try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
                return;
            } catch (wttrErr) {
                console.error('❌ wttr.in fallback failed:', wttrErr.message);
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                return sock.sendMessage(jid, {
                    text: `❌ *Impossible de récupérer la météo.*\n\n${wttrErr.message}`,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
        }

        // ─── Construction du texte (Open-Meteo) ───
        const c = data.current;
        const d = data.daily;

        let text =
            `⛅ *Météo — ${geo.name}, ${geo.country}*\n\n` +
            `${weatherLabel(c.weather_code)}\n` +
            `🌡️ *Température:* ${c.temperature_2m}°C (ressenti ${c.apparent_temperature}°C)\n` +
            `💧 *Humidité:* ${c.relative_humidity_2m}%\n` +
            `💨 *Vent:* ${c.wind_speed_10m} km/h\n\n`;

        // Prévisions 5 jours
        text += `📅 *Prévisions*\n`;
        for (let i = 0; i < Math.min(5, d.time.length); i++) {
            const date = new Date(d.time[i]).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
            text += `• ${date}: ${weatherLabel(d.weather_code[i])} — ${d.temperature_2m_min[i]}°C / ${d.temperature_2m_max[i]}°C`;
            if (d.precipitation_probability_max?.[i] != null) {
                text += ` (💧 ${d.precipitation_probability_max[i]}%)`;
            }
            text += `\n`;
        }

        text += `\n🔧 *Source:* ${source}\n⚡ _Zenitsu Weather_`;

        // ─── Envoi de la carte visuelle (wttr.in PNG) ───
        try {
            const png = await fetchWttrPng(geo.name);
            await sock.sendMessage(jid, {
                image: png,
                caption: text,
                contextInfo: STYLE,
            }, { quoted: msg });
        } catch (pngErr) {
            console.warn('⚠️ wttr.in PNG failed:', pngErr.message);
            await sock.sendMessage(jid, { text, contextInfo: STYLE }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};