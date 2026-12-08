//commands/news.js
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

const NEWS_API = 'https://apis.davidcyriltech.my.id/news/trending';
const API_TIMEOUT = 25000;
const OG_TIMEOUT = 15000;
const MAX_ARTICLES = 3;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(str) {
    try { const u = new URL(str); return u.protocol === 'http:' || u.protocol === 'https:'; }
    catch { return false; }
}

/**
 * Extrait les articles depuis la réponse de l'API news.
 * Gère plusieurs structures possibles.
 */
function extractArticles(data) {
    if (!data) return [];
    let raw = [];
    if (Array.isArray(data.result)) raw = data.result;
    else if (Array.isArray(data.data)) raw = data.data;
    else if (Array.isArray(data.articles)) raw = data.articles;
    else if (Array.isArray(data)) raw = data;
    else if (data.result && typeof data.result === 'object') raw = [data.result];

    return raw.map(item => ({
        title: item.title || item.headline || 'Untitled',
        url: item.url || item.link || item.source_url || '',
        image: item.image || item.thumbnail || item.urlToImage || '',
        description: item.description || item.desc || item.snippet || '',
        source: item.source || item.site || '',
    })).filter(a => a.url && isValidUrl(a.url));
}

/**
 * Scrape les balises Open Graph d'une URL (fallback).
 * N'exécute pas JS — même logique que le crawler WhatsApp.
 */
async function scrapeOG(url) {
    try {
        const { data: html } = await axios.get(url, {
            timeout: OG_TIMEOUT,
            headers: { 'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml' },
            maxRedirects: 3,
            validateStatus: s => s >= 200 && s < 400,
        });

        const get = (prop) => {
            const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
            const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
            return (html.match(re) || html.match(re2) || [])[1] || '';
        };

        const getTitle = () => {
            const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            return t ? t[1].trim() : '';
        };

        return {
            title: get('og:title') || getTitle() || 'Sans titre',
            description: get('og:description') || get('description') || '',
            image: get('og:image') || get('twitter:image') || '',
            siteName: get('og:site_name') || '',
        };
    } catch (err) {
        console.warn(`⚠️ OG scrape failed for ${url}: ${err.message}`);
        return null;
    }
}

async function downloadThumb(url) {
    if (!url || !isValidUrl(url)) return null;
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 15000,
            maxContentLength: 5 * 1024 * 1024,
            headers: { 'User-Agent': UA, 'Referer': new URL(url).origin },
        });
        const buf = Buffer.from(res.data);
        return buf.length > 100 ? buf : null;
    } catch { return null; }
}

function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); }
    catch { return ''; }
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'news',
    aliases: ['headlines', 'trendingnews', 'newspreview'],
    category: 'search',

    async execute({ sock, msg, args, jid }) {
        const input = args.join(' ').trim();

        // ─── Sans argument → aide + exemple ───
        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '📰 *News & Link Preview*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.news <url or topic>\n\n' +
                    '✨ *Examples:*\n' +
                    '.news https://www.bbc.com/news\n' +
                    '.news tech\n\n' +
                    '💡 Displays the first 3 articles as WhatsApp link previews.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📰', key: msg.key } }); } catch (_) {}

        // ═══════════════════
        // CAS 1 : L'input est une URL → scrape OG directement
        // ═══════════════════
        if (isValidUrl(input)) {
            const og = await scrapeOG(input);

            if (!og) {
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                return sock.sendMessage(jid, {
                    text:
                        '❌ *Unable to fetch link preview*\n\n' +
                        'The site may block scrapers or be unreachable.\n\n' +
                        '⚡ Check the URL and try again.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            const thumb = await downloadThumb(og.image);

            await sendPreview(sock, jid, msg, {
                url: input,
                title: og.title,
                body: og.description,
                source: og.siteName || domainOf(input),
                thumbnail: thumb,
            });

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            return;
        }

        // ═══════════════════
        // CAS 2 : L'input est un thème → API news
        // ═══════════════════
        let articles;
        try {
            const { data } = await axios.get(
                `${NEWS_API}?q=${encodeURIComponent(input)}`,
                { timeout: API_TIMEOUT }
            );

            articles = extractArticles(data);
            if (articles.length === 0) throw new Error('No articles returned');
        } catch (err) {
            console.error('❌ news API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Failed to fetch news*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Try again or use a direct URL: .news https://...',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const selected = articles.slice(0, MAX_ARTICLES);

        // ─── Envoi séquentiel avec petit délai ───
        for (let i = 0; i < selected.length; i++) {
            const art = selected[i];

            // Si l'API ne fournit pas d'image, tenter un scrape OG
            if (!art.image) {
                const og = await scrapeOG(art.url);
                if (og) {
                    art.image = art.image || og.image;
                    art.description = art.description || og.description;
                    art.title = art.title === 'Untitled' ? og.title : art.title;
                }
            }

            const thumb = await downloadThumb(art.image);

            await sendPreview(sock, jid, msg, {
                url: art.url,
                title: art.title,
                body: art.description || `Source: ${domainOf(art.url)}`,
                source: art.source || domainOf(art.url),
                thumbnail: thumb,
            }, i === 0);

            // délai entre les cartes
            if (i < selected.length - 1) {
                await new Promise(r => setTimeout(r, 1200));
            }
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};

// ═══════════════════════════════════════
// SEND PREVIEW CARD
// ═══════════════════════════════════════

async function sendPreview(sock, jid, msg, { url, title, body, source, thumbnail }, quote = true) {
    const text = `📰 *${title}*\n\n` +
        (body ? `${body.substring(0, 250)}${body.length > 250 ? '…' : ''}\n\n` : '') +
        `🔗 ${url}`;

    const externalAdReply = {
        title: title.substring(0, 120),
        body: (body || source || '').substring(0, 200),
        url,
        sourceUrl: url,
        mediaType: thumbnail ? 1 : 0, // 1 = image, 0 = none
        thumbnail: thumbnail || undefined,
        renderLargerThumbnail: true,
        showAdAttribution: false,
    };

    try {
        await sock.sendMessage(jid, {
            text,
            externalAdReply,
            contextInfo: STYLE,
        }, quote ? { quoted: msg } : undefined);
    } catch (err) {
        console.warn('⚠️ externalAdReply send failed, falling back to plain text:', err.message);

        // Fallback : texte + image séparée si thumbnail existe
        try {
            if (thumbnail) {
                await sock.sendMessage(jid, {
                    image: thumbnail,
                    caption: text,
                    contextInfo: STYLE,
                }, quote ? { quoted: msg } : undefined);
            } else {
                await sock.sendMessage(jid, { text, contextInfo: STYLE }, quote ? { quoted: msg } : undefined);
            }
        } catch (fallbackErr) {
            console.error('❌ news fallback send error:', fallbackErr.message);
        }
    }
}