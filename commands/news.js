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
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(str) {
    try {
        const u = new URL(str);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}

function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); }
    catch { return ''; }
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

/**
 * Extract articles from various possible API shapes.
 */
function extractArticles(data) {
    if (!data) return [];
    let raw = [];
    if (Array.isArray(data.result)) raw = data.result;
    else if (Array.isArray(data.data)) raw = data.data;
    else if (Array.isArray(data.articles)) raw = data.articles;
    else if (Array.isArray(data)) raw = data;
    else if (data.result && typeof data.result === 'object') raw = [data.result];

    return raw
        .map((item) => ({
            title: item.title || item.headline || item.name || 'Untitled',
            url: item.url || item.link || item.source_url || item.permalink || '',
            image: item.image || item.thumbnail || item.urlToImage || item.img || '',
            description: item.description || item.desc || item.snippet || item.excerpt || '',
            source: item.source || item.site || item.publisher || '',
        }))
        .filter((a) => a.url && isValidUrl(a.url));
}

/**
 * Fetch news from the API.
 * Tries topic-filtered URL first (if topic provided), falls back to base URL.
 */
async function fetchNews(topic) {
    const urls = [];
    if (topic && topic.trim()) {
        urls.push(`${NEWS_API}?q=${encodeURIComponent(topic.trim())}`);
    }
    urls.push(NEWS_API);

    let lastErr = null;

    for (const url of urls) {
        try {
            console.log(`📰 news: fetching ${url}...`);
            const { data } = await axios.get(url, {
                timeout: API_TIMEOUT,
                headers: { 'User-Agent': UA, Accept: 'application/json' },
            });

            const articles = extractArticles(data);
            if (articles.length > 0) {
                console.log(`✅ news: ${articles.length} article(s) from ${url}`);
                return articles;
            }
        } catch (err) {
            console.warn(`⚠️ news: ${url} failed → ${err.message}`);
            lastErr = err;
        }
    }

    if (lastErr) throw lastErr;
    throw new Error('No articles returned by the API');
}

/**
 * Scrape Open Graph tags (link preview data).
 * Does not execute JS — same behavior as WhatsApp's crawler.
 */
async function scrapeOG(url) {
    try {
        const { data: html } = await axios.get(url, {
            timeout: OG_TIMEOUT,
            headers: {
                'User-Agent': UA,
                Accept: 'text/html,application/xhtml+xml',
            },
            maxRedirects: 3,
            validateStatus: (s) => s >= 200 && s < 400,
        });

        const get = (prop) => {
            const re1 = new RegExp(
                `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
                'i'
            );
            const re2 = new RegExp(
                `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
                'i'
            );
            return (html.match(re1) || html.match(re2) || [])[1] || '';
        };

        const getTitleTag = () => {
            const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            return t ? t[1].trim() : '';
        };

        const result = {
            title: get('og:title') || get('twitter:title') || getTitleTag() || 'Sans titre',
            description:
                get('og:description') || get('twitter:description') || get('description') || '',
            image: get('og:image') || get('twitter:image') || '',
            siteName: get('og:site_name') || '',
        };

        // Only return if we have at least a title or image
        if (!result.title && !result.image) return null;
        return result;
    } catch (err) {
        console.warn(`⚠️ news: OG scrape failed for ${url} → ${err.message}`);
        return null;
    }
}

/**
 * Download a thumbnail as buffer.
 */
async function downloadThumb(url) {
    if (!url || !isValidUrl(url)) return null;
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 15000,
            maxContentLength: MAX_THUMB_BYTES,
            headers: {
                'User-Agent': UA,
                Referer: new URL(url).origin,
                Accept: 'image/*',
            },
        });
        const buf = Buffer.from(res.data);
        return buf.length > 100 ? buf : null;
    } catch (err) {
        console.warn(`⚠️ news: thumb download failed → ${err.message}`);
        return null;
    }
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

        // ─── Sans argument → aide ───
        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '📰 *News & Link Preview*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.news <url or topic>\n\n' +
                    '✨ *Examples:*\n' +
                    '.news https://www.bbc.com/news\n' +
                    '.news tech\n' +
                    '.news football\n\n' +
                    '💡 Displays the first 3 articles with WhatsApp-style previews.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📰', key: msg.key } }); } catch (_) {}

        // ═══════════════════
        // CAS 1 : URL → link preview direct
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
        // CAS 2 : Topic → news API
        // ═══════════════════
        let articles;
        try {
            articles = await fetchNews(input);
        } catch (err) {
            console.error('❌ news API error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    '❌ *Failed to fetch news*\n\n' +
                    `${err.message}\n\n` +
                    '⚡ Try again, or use a direct URL: .news https://...',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Les 3 premiers uniquement ───
        const selected = articles.slice(0, MAX_ARTICLES);

        // ─── Envoi séquentiel ───
        for (let i = 0; i < selected.length; i++) {
            const art = selected[i];

            // Enrichir avec OG si l'API n'a pas fourni d'image/description
            if (!art.image || !art.description) {
                const og = await scrapeOG(art.url);
                if (og) {
                    art.image = art.image || og.image;
                    art.description = art.description || og.description;
                    if (!art.title || art.title === 'Untitled') art.title = og.title;
                }
            }

            const thumb = await downloadThumb(art.image);

            await sendPreview(
                sock,
                jid,
                msg,
                {
                    url: art.url,
                    title: art.title || 'Untitled',
                    body: art.description || `Source: ${domainOf(art.url)}`,
                    source: art.source || domainOf(art.url),
                    thumbnail: thumb,
                },
                i === 0 // quote seulement la première
            );

            // Délai entre les cartes pour ne pas saturer WhatsApp
            if (i < selected.length - 1) {
                await sleep(1200);
            }
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};

// ═══════════════════════════════════════
// SEND PREVIEW CARD (WhatsApp-style)
// ═══════════════════════════════════════

async function sendPreview(sock, jid, msg, { url, title, body, source, thumbnail }, quote = true) {
    const opts = quote ? { quoted: msg } : undefined;

    const text =
        `📰 *${title}*\n\n` +
        (body ? `${body.substring(0, 250)}${body.length > 250 ? '…' : ''}\n\n` : '') +
        `🔗 ${url}`;

    // ─── externalAdReply DOIT être dans contextInfo ───
    const externalAdReply = {
        title: (title || '').substring(0, 120),
        body: (body || source || '').substring(0, 200),
        mediaType: thumbnail ? 1 : 0,
        sourceUrl: url,
        thumbnail: thumbnail || undefined,
        renderLargerThumbnail: !!thumbnail,
        showAdAttribution: false,
    };

    // ─── Try 1 : preview card (WhatsApp-style header) ───
    try {
        await sock.sendMessage(jid, {
            text,
            contextInfo: {
                ...STYLE,
                externalAdReply,
            },
        }, opts);
        console.log(`✅ news: preview sent → ${url}`);
        return;
    } catch (err) {
        console.warn(`⚠️ news: preview failed → ${err.message} — falling back`);
    }

    // ─── Try 2 : image + caption (si image dispo) ───
    if (thumbnail) {
        try {
            await sock.sendMessage(jid, {
                image: thumbnail,
                caption: text,
                contextInfo: STYLE,
            }, opts);
            console.log(`✅ news: image+caption sent → ${url}`);
            return;
        } catch (err) {
            console.warn(`⚠️ news: image+caption failed → ${err.message}`);
        }
    }

    // ─── Try 3 : texte seul ───
    try {
        await sock.sendMessage(jid, {
            text,
            contextInfo: STYLE,
        }, opts);
        console.log(`✅ news: text-only sent → ${url}`);
    } catch (err) {
        console.error(`❌ news: all send attempts failed → ${err.message}`);
    }
}