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

const API_TIMEOUT = 20000;
const OG_TIMEOUT = 15000;
const MAX_ARTICLES = 3;
const MAX_THUMB_BYTES = 5 * 1024 * 1024;
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Catégories → mapping Google News RSS
const CATEGORIES = {
    sport:      { topic: 'SPORTS',       keywords: 'sport OR football OR basketball' },
    sports:     { topic: 'SPORTS',       keywords: 'sport OR football OR basketball' },
    tech:       { topic: 'TECHNOLOGY',   keywords: 'technology OR tech OR AI' },
    technology: { topic: 'TECHNOLOGY',   keywords: 'technology OR tech OR AI' },
    science:    { topic: 'SCIENCE',      keywords: 'science OR research OR discovery' },
    nature:     { topic: 'ENVIRONMENT',  keywords: 'nature OR environment OR climate' },
    health:     { topic: 'HEALTH',       keywords: 'health OR medicine OR wellness' },
    business:   { topic: 'BUSINESS',     keywords: 'business OR economy OR finance' },
    world:      { topic: 'WORLD',        keywords: 'world OR international OR global' },
    entertainment: { topic: 'ENTERTAINMENT', keywords: 'entertainment OR cinema OR music' },
};

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function isValidUrl(str) {
    try {
        const u = new URL(str);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch { return false; }
}

function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); }
    catch { return ''; }
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Extrait les articles d'une réponse RSS (XML → tableau d'objets).
 */
function parseRss(xml) {
    const items = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(xml)) !== null) {
        const block = match[1];
        const getTag = (tag) => {
            const m = block.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'));
            return m ? m[1].trim() : '';
        };

        const title = getTag('title');
        const link = getTag('link');
        const description = getTag('description');
        const pubDate = getTag('pubDate');
        const source = getTag('source');

        // Parfois l'image est dans <enclosure> ou <media:content>
        let image = '';
        const enclosure = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
        if (enclosure) image = enclosure[1];
        const media = block.match(/<media:content[^>]+url=["']([^"']+)["']/i);
        if (!image && media) image = media[1];

        if (title && link) {
            items.push({
                title,
                url: link,
                description: description.replace(/<[^>]+>/g, '').substring(0, 200),
                image,
                source: source || domainOf(link),
                publishedAt: pubDate,
            });
        }
    }
    return items;
}

/**
 * Construit l'URL Google News RSS pour une catégorie donnée.
 */
function buildGoogleNewsUrl(category, locale = 'fr') {
    const cat = CATEGORIES[category.toLowerCase()];
    const base = 'https://news.google.com/rss';

    if (cat) {
        // Topic feed
        const params = `hl=${locale}&gl=${locale.toUpperCase()}&ceid=${locale.toUpperCase()}:${locale}`;
        return `${base}/headlines/section/topic/${cat.topic}?${params}`;
    }

    // Recherche par mot-clé
    const query = encodeURIComponent(category);
    return `${base}/search?q=${query}&hl=${locale}&gl=${locale.toUpperCase()}&ceid=${locale.toUpperCase()}:${locale}`;
}

// ═══════════════════════════════════════
// SOURCES DE NEWS (fallback chain)
// ═══════════════════════════════════════

async function fetchFromGoogleNews(category) {
    const url = buildGoogleNewsUrl(category);
    console.log(`📰 Google News RSS: ${url}`);
    const { data: xml } = await axios.get(url, {
        timeout: API_TIMEOUT,
        headers: { 'User-Agent': UA, Accept: 'application/rss+xml,application/xml,text/xml' },
        responseType: 'text',
    });
    const articles = parseRss(xml);
    if (articles.length === 0) throw new Error('Google News: aucun article');
    return articles;
}

async function fetchFromNewsMCP(category) {
    const topicMap = {
        sport: 'sports', tech: 'technology', science: 'science',
        nature: 'environment', health: 'health', business: 'economy',
    };
    const topic = topicMap[category.toLowerCase()] || category.toLowerCase();

    const { data } = await axios.get('https://newsmcp.io/v1/news/', {
        params: { topic, limit: 10 },
        timeout: API_TIMEOUT,
        headers: { 'User-Agent': UA, Accept: 'application/json' },
    });

    const items = data?.articles || data?.news || data?.results || [];
    if (items.length === 0) throw new Error('NewsMCP: aucun article');

    return items.map(a => ({
        title: a.title || 'Sans titre',
        url: a.url || a.link || '',
        description: a.description || a.summary || '',
        image: a.image || a.thumbnail || '',
        source: a.source || a.publisher || '',
    })).filter(a => a.url && isValidUrl(a.url));
}

async function fetchFromDavidCyril() {
    const { data } = await axios.get(
        'https://apis.davidcyriltech.my.id/news/trending',
        { timeout: API_TIMEOUT, headers: { 'User-Agent': UA, Accept: 'application/json' } }
    );
    let raw = data?.result || data?.data || data?.articles || (Array.isArray(data) ? data : []);
    const articles = raw.map(item => ({
        title: item.title || item.headline || 'Untitled',
        url: item.url || item.link || '',
        image: item.image || item.thumbnail || item.urlToImage || '',
        description: item.description || item.desc || '',
        source: item.source || '',
    })).filter(a => a.url && isValidUrl(a.url));

    if (articles.length === 0) throw new Error('DavidCyril: aucun article');
    return articles;
}

const NEWS_SOURCES = [
    { name: 'Google News RSS', fn: fetchFromGoogleNews },
    { name: 'NewsMCP', fn: fetchFromNewsMCP },
    { name: 'DavidCyril Trending', fn: fetchFromDavidCyril },
];

// ═══════════════════════════════════════
// SCRAPE OG + THUMB
// ═══════════════════════════════════════

async function scrapeOG(url) {
    try {
        const { data: html } = await axios.get(url, {
            timeout: OG_TIMEOUT,
            headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
            maxRedirects: 3,
            validateStatus: s => s >= 200 && s < 400,
        });

        const get = (prop) => {
            const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
            const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
            return (html.match(re1) || html.match(re2) || [])[1] || '';
        };
        const getTitleTag = () => {
            const t = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            return t ? t[1].trim() : '';
        };

        const result = {
            title: get('og:title') || get('twitter:title') || getTitleTag() || '',
            description: get('og:description') || get('twitter:description') || get('description') || '',
            image: get('og:image') || get('twitter:image') || '',
            siteName: get('og:site_name') || '',
        };
        return (result.title || result.image) ? result : null;
    } catch (err) {
        console.warn(`⚠️ OG scrape failed: ${err.message}`);
        return null;
    }
}

async function downloadThumb(url) {
    if (!url || !isValidUrl(url)) return null;
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 12000,
            maxContentLength: MAX_THUMB_BYTES,
            headers: { 'User-Agent': UA, Referer: new URL(url).origin, Accept: 'image/*' },
        });
        const buf = Buffer.from(res.data);
        return buf.length > 100 ? buf : null;
    } catch { return null; }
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

        if (!input) {
            const cats = Object.keys(CATEGORIES).join(', ');
            return sock.sendMessage(jid, {
                text:
                    '📰 *News & Link Preview*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.news <category>\n' +
                    '.news <url>\n\n' +
                    '✨ *Categories:*\n' +
                    `${cats}\n\n` +
                    '💡 Ex: .news sport | .news tech | .news science | .news nature',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📰', key: msg.key } }); } catch (_) {}

        // ─── CAS 1 : URL → link preview ───
        if (isValidUrl(input)) {
            const og = await scrapeOG(input);
            if (!og) {
                try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
                return sock.sendMessage(jid, {
                    text: '❌ *Unable to fetch link preview*',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
            const thumb = await downloadThumb(og.image);
            await sendPreview(sock, jid, msg, {
                url: input,
                title: og.title || domainOf(input),
                body: og.description || `Source: ${og.siteName || domainOf(input)}`,
                source: og.siteName || domainOf(input),
                thumbnail: thumb,
            });
            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            return;
        }

        // ─── CAS 2 : catégorie → news ───
        const category = input.toLowerCase();
        let articles = null;
        let usedSource = '';

        for (const source of NEWS_SOURCES) {
            try {
                console.log(`📰 Trying ${source.name} for "${category}"...`);
                const result = await source.fn(category);
                if (result?.length) {
                    articles = result;
                    usedSource = source.name;
                    console.log(`✅ ${source.name}: ${result.length} articles`);
                    break;
                }
            } catch (err) {
                console.warn(`⚠️ ${source.name}: ${err.message}`);
            }
        }

        if (!articles?.length) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: `❌ *Aucune news trouvée pour "${category}".*\n\nEssaie : sport, tech, science, nature...`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const selected = articles.slice(0, MAX_ARTICLES);

        // Message d'attente
        await sock.sendMessage(jid, {
            text: `📰 *${category.toUpperCase()}* — ${selected.length} articles via ${usedSource}\n⏳ _Chargement..._`,
            contextInfo: STYLE,
        }, { quoted: msg });

        for (let i = 0; i < selected.length; i++) {
            const art = selected[i];

            // Enrichir avec OG si image/description manquante
            if (!art.image || !art.description) {
                const og = await scrapeOG(art.url);
                if (og) {
                    art.image = art.image || og.image;
                    art.description = art.description || og.description;
                    if (!art.title) art.title = og.title;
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

            if (i < selected.length - 1) await sleep(1200);
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    },
};

// ═══════════════════════════════════════
// SEND PREVIEW CARD
// ═══════════════════════════════════════

async function sendPreview(sock, jid, msg, { url, title, body, source, thumbnail }, quote = true) {
    const opts = quote ? { quoted: msg } : undefined;

    const text =
        `📰 *${title || 'Sans titre'}*\n\n` +
        (body ? `${body.substring(0, 250)}${body.length > 250 ? '…' : ''}\n\n` : '') +
        `🔗 ${url}`;

    const externalAdReply = {
        title: (title || '').substring(0, 120),
        body: (body || source || '').substring(0, 200),
        mediaType: thumbnail ? 1 : 0,
        sourceUrl: url,
        thumbnail: thumbnail || undefined,
        renderLargerThumbnail: !!thumbnail,
        showAdAttribution: false,
    };

    try {
        await sock.sendMessage(jid, {
            text,
            contextInfo: { ...STYLE, externalAdReply },
        }, opts);
        return;
    } catch (err) { console.warn(`⚠️ preview failed: ${err.message}`); }

    if (thumbnail) {
        try {
            await sock.sendMessage(jid, {
                image: thumbnail,
                caption: text,
                contextInfo: STYLE,
            }, opts);
            return;
        } catch (err) { console.warn(`⚠️ image+caption failed: ${err.message}`); }
    }

    try {
        await sock.sendMessage(jid, { text, contextInfo: STYLE }, opts);
    } catch (err) { console.error(`❌ all send failed: ${err.message}`); }
}