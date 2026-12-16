//commands/tiktok.js
const axios = require('axios');
const { fallbackRunner } = require('../utils/fallbackRunner');

// ═══════════════════════════════════════
// STYLE
// ═══════════════════════════════════════
const STYLE = {
    forwardingScore: 540,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 340,
    },
};

// ═══════════════════════════════════════
// FULL BROWSER HEADERS (essentiels pour Cloudflare)
// ═══════════════════════════════════════
function chromeHeaders(extra = {}) {
    return {
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
            '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24", "Google Chrome";v="131"',
        'sec-ch-ua-mobile': '?0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-fetch-dest': 'empty',
        'sec-fetch-mode': 'cors',
        'sec-fetch-site': 'same-origin',
        'Referer': 'https://www.tikwm.com/',
        'Origin': 'https://www.tikwm.com',
        'Connection': 'keep-alive',
        ...extra,
    };
}

function iphoneHeaders() {
    return {
        'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 ' +
            '(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': 'https://www.tikwm.com/',
    };
}

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════
function formatNumber(n) {
    if (!n) return '0';
    n = parseInt(n, 10) || 0;
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return n.toString();
}
function formatDuration(s) {
    if (!s) return '0s';
    const m = Math.floor(s / 60), r = s % 60;
    return m > 0 ? `${m}m ${r}s` : `${r}s`;
}
function formatSize(b) {
    if (!b) return 'N/A';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / 1048576).toFixed(2)} MB`;
}
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

// ═══════════════════════════════════════
// DOWNLOAD BUFFER (avec fallback proxy pour CDN TikTok)
// ═══════════════════════════════════════
async function downloadBuffer(url, opts = {}) {
    const { timeout = 90000, referer = 'https://www.tikwm.com/' } = opts;

    // ─── Tentative 1 : direct avec headers complets ───
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout,
            maxRedirects: 5,
            maxContentLength: 200 * 1024 * 1024,
            headers: {
                'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
                    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                'Accept': '*/*',
                'Accept-Language': 'en-US,en;q=0.9',
                'Referer': referer,
                'Origin': 'https://www.tiktok.com',
                'Range': 'bytes=0-',
            },
        });
        const buf = Buffer.from(res.data);
        if (buf.length < 1024) throw new Error('too small');
        return buf;
    } catch (err) {
        console.warn(`⚠️ direct download failed: ${err.message}`);
    }

    // ─── Tentative 2 : via corsproxy.io ───
    try {
        const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(url)}`;
        const res = await axios.get(proxyUrl, {
            responseType: 'arraybuffer',
            timeout,
            maxContentLength: 200 * 1024 * 1024,
            headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        const buf = Buffer.from(res.data);
        if (buf.length < 1024) throw new Error('proxy too small');
        console.log('✅ downloaded via corsproxy');
        return buf;
    } catch (err) {
        console.warn(`⚠️ corsproxy failed: ${err.message}`);
    }

    // ─── Tentative 3 : via allorigins ───
    try {
        const proxyUrl = `https://api.allorigins.win/raw?url=${encodeURIComponent(url)}`;
        const res = await axios.get(proxyUrl, {
            responseType: 'arraybuffer',
            timeout,
            maxContentLength: 200 * 1024 * 1024,
        });
        const buf = Buffer.from(res.data);
        if (buf.length < 1024) throw new Error('allorigins too small');
        console.log('✅ downloaded via allorigins');
        return buf;
    } catch (err) {
        console.warn(`⚠️ allorigins failed: ${err.message}`);
    }

    throw new Error('All download methods failed (direct + proxies)');
}

// ═══════════════════════════════════════
// TIKWM (multiple attempts internes)
// ═══════════════════════════════════════
async function fetchTikWM(url) {
    const attempts = [
        {
            label: 'GET + full Chrome headers',
            fn: () => axios.get('https://www.tikwm.com/api/', {
                params: { url, hd: 1 },
                timeout: 30000,
                headers: chromeHeaders(),
            }),
        },
        {
            label: 'GET simple (query params inline)',
            fn: () => axios.get(
                `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`,
                { timeout: 30000, headers: chromeHeaders() }
            ),
        },
        {
            label: 'GET iPhone UA',
            fn: () => axios.get(
                `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`,
                { timeout: 30000, headers: iphoneHeaders() }
            ),
        },
        {
            label: 'POST form-urlencoded',
            fn: () => axios.post(
                'https://www.tikwm.com/api/',
                new URLSearchParams({ url, hd: '1' }).toString(),
                {
                    timeout: 30000,
                    headers: chromeHeaders({
                        'Content-Type': 'application/x-www-form-urlencoded',
                    }),
                }
            ),
        },
    ];

    for (const attempt of attempts) {
        try {
            console.log(`  ↪️ TikWM: ${attempt.label}`);
            const res = await attempt.fn();
            const d = res.data?.data;
            if (!d) {
                console.warn(`  ⚠️ TikWM no data (${attempt.label})`);
                continue;
            }
            console.log(`  ✅ TikWM OK (${attempt.label})`);
            return parseTikWM(d);
        } catch (err) {
            console.warn(`  ⚠️ TikWM ${attempt.label}: ${err.message}`);
        }
    }
    throw new Error('TikWM: all attempts failed');
}

function parseTikWM(d) {
    return {
        type: d.images?.length ? 'images' : 'video',
        title: d.title || 'No title',
        author: d.author?.unique_id || 'Unknown',
        authorName: d.author?.nickname || 'Unknown',
        likes: d.digg_count || 0,
        comments: d.comment_count || 0,
        shares: d.share_count || 0,
        downloads: d.download_count || 0,
        collects: d.collect_count || 0,
        views: d.play_count || 0,
        duration: d.duration || 0,
        size: d.size || 0,
        musicTitle: d.music_info?.title || 'Unknown',
        musicAuthor: d.music_info?.author || '',
        musicUrl: d.music || d.music_info?.play || null,
        coverUrl: d.cover || d.origin_cover || null,
        videoUrlHD: d.hdplay || null,
        videoUrl: d.play || null,
        videoUrlWM: d.wmplay || null,
        images: d.images || [],
    };
}

// ═══════════════════════════════════════
// ALTERNATE PROVIDERS
// ═══════════════════════════════════════

async function fetchTiklydown(url) {
    const { data } = await axios.get(
        `https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(url)}`,
        { timeout: 25000, headers: chromeHeaders() }
    );
    const v = data?.video || data;
    if (!v?.noWatermark && !v?.watermark) throw new Error('No video');
    return {
        type: 'video',
        title: data?.title || 'No title',
        author: data?.author?.unique_id || 'Unknown',
        authorName: data?.author?.name || 'Unknown',
        likes: 0, comments: 0, shares: 0, downloads: 0, collects: 0,
        views: 0, duration: 0, size: 0,
        musicTitle: data?.music?.title || 'Unknown',
        musicAuthor: data?.music?.author || '',
        musicUrl: data?.music?.playUrl || null,
        coverUrl: data?.video?.cover || null,
        videoUrlHD: v.noWatermark || null,
        videoUrl: v.noWatermark || null,
        videoUrlWM: v.watermark || null,
        images: [],
    };
}

async function fetchTikmate(url) {
    const { data } = await axios.get(
        `https://api.tikmate.app/api/v1/tiktok?url=${encodeURIComponent(url)}`,
        { timeout: 25000, headers: chromeHeaders({ Referer: 'https://tikmate.app/' }) }
    );
    if (!data?.video) throw new Error('No video');
    return {
        type: data.images?.length ? 'images' : 'video',
        title: data.description || 'No title',
        author: data.author?.username || 'Unknown',
        authorName: data.author?.name || 'Unknown',
        likes: data.likes || 0, comments: data.comments || 0,
        shares: data.shares || 0, downloads: data.downloads || 0,
        collects: 0, views: data.views || 0,
        duration: data.duration || 0, size: data.size || 0,
        musicTitle: data.music?.title || 'Unknown',
        musicAuthor: data.music?.author || '',
        musicUrl: data.music?.url || null,
        coverUrl: data.cover || null,
        videoUrlHD: data.video_hd || null,
        videoUrl: data.video || null,
        videoUrlWM: null,
        images: data.images || [],
    };
}

async function fetchSSSTik(url) {
    // ssstik.io passe par une session — on utilise leur endpoint public
    const { data } = await axios.post(
        'https://ssstik.io/abc?url=dl',
        new URLSearchParams({ id: url, locale: 'en', tt: '' }).toString(),
        {
            timeout: 25000,
            headers: chromeHeaders({
                'Content-Type': 'application/x-www-form-urlencoded',
                Referer: 'https://ssstik.io/en-1',
                Origin: 'https://ssstik.io',
            }),
        }
    );
    if (!data?.links?.length && !data?.video) throw new Error('No video');
    return {
        type: 'video',
        title: data?.title || 'No title',
        author: 'Unknown', authorName: 'Unknown',
        likes: 0, comments: 0, shares: 0, downloads: 0, collects: 0, views: 0,
        duration: 0, size: 0,
        musicTitle: 'Unknown', musicAuthor: '', musicUrl: null,
        coverUrl: data?.cover || null,
        videoUrlHD: data?.links?.[0]?.url || null,
        videoUrl: data?.links?.[0]?.url || data?.video || null,
        videoUrlWM: null,
        images: [],
    };
}

// ═══════════════════════════════════════
// META PROVIDERS (fallback chain)
// ═══════════════════════════════════════

const META_PROVIDERS = [
    { name: 'TikWM',      fn: fetchTikWM },
    { name: 'Tiklydown',  fn: fetchTiklydown },
    { name: 'Tikmate',    fn: fetchTikmate },
    { name: 'SSSTik',     fn: fetchSSSTik },
];

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'tiktok',
    aliases: ['tt', 'tik', 'tiktokdl'],
    category: 'downloader',

    async execute({ sock, msg, args, jid }) {
        const from = jid || msg?.key?.remoteJid;
        const url = args[0];
        if (!from) return;

        if (!url || !/tiktok\.com/i.test(url)) {
            if (msg?.key) await sock.sendMessage(from, { react: { text: '❓', key: msg.key } }).catch(() => {});
            return sock.sendMessage(from, {
                text: '❌ *Usage:*\n`.tiktok [TikTok link]`\n\n*Examples:*\n`.tiktok https://vm.tiktok.com/xxxxx`',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (msg?.key) await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }).catch(() => {});

        try {
            // ─── 1. Metadata (fallback chain) ───
            const { result: data, provider: metaProvider } = await fallbackRunner(
                META_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(url) })),
                { stopOnFirstSuccess: true, delayBetweenMs: 400 }
            );

            // ─── 2. Caption ───
            const caption = `╭━━━━❲ *TIKTOK DOWNLOAD* ❳━━━━╮
┃  🎵 *Title:* ${(data.title || 'No title').substring(0, 100)}
┃  👤 *Author:* @${data.author} (${data.authorName || 'Unknown'})
┃
┃  📊 *Statistics:*
┃  • ❤️ Likes: ${formatNumber(data.likes)}
┃  • 💬 Comments: ${formatNumber(data.comments)}
┃  • 👁️ Views: ${formatNumber(data.views)}
┃  • 🔄 Shares: ${formatNumber(data.shares)}
┃  • 📥 Downloads: ${formatNumber(data.downloads)}
┃
┃  ⏱️ *Duration:* ${formatDuration(data.duration)}
┃  🎶 *Music:* ${(data.musicTitle || 'Unknown').substring(0, 50)}
┃  🎤 *Artist:* ${data.musicAuthor || 'Unknown'}
┃
┃  📁 *Type:* ${data.type === 'images' ? `Photos (${data.images.length})` : 'Video'}
┃  📦 *Size:* ${formatSize(data.size)}
┃  🔧 *Source:* ${metaProvider}
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯

_⚡ Maximum quality • ©CybernovA_`;

            // ─── 3. Cover ───
            let coverSent = false;
            if (data.coverUrl) {
                try {
                    const coverBuf = await downloadBuffer(data.coverUrl, { timeout: 15000 });
                    await sock.sendMessage(from, { image: coverBuf, caption, contextInfo: STYLE }, { quoted: msg });
                    coverSent = true;
                } catch (err) { console.warn('⚠️ cover failed:', err.message); }
            }
            if (!coverSent) await sock.sendMessage(from, { text: caption, contextInfo: STYLE }, { quoted: msg });

            await delay(1200);

            // ─── 4. Photos carousel ───
            if (data.type === 'images') {
                const maxImages = Math.min(data.images.length, 10);
                for (let i = 0; i < maxImages; i++) {
                    try {
                        const imgBuf = await downloadBuffer(data.images[i], { timeout: 20000 });
                        await sock.sendMessage(from, {
                            image: imgBuf,
                            caption: `📸 *Photo ${i + 1}/${maxImages}*`,
                            contextInfo: STYLE,
                        }, { quoted: i === 0 ? msg : undefined });
                        await delay(800);
                    } catch (err) { console.warn(`⚠️ photo ${i + 1}:`, err.message); }
                }
            }

            // ─── 5. Video ───
            else {
                const candidates = [
                    { url: data.videoUrlHD, label: 'HD' },
                    { url: data.videoUrl,   label: 'No-Watermark' },
                    { url: data.videoUrlWM, label: 'Watermark' },
                ].filter(c => c.url);

                let videoBuf = null, videoLabel = 'none';
                for (const c of candidates) {
                    try {
                        console.log(`📥 Trying ${c.label}...`);
                        videoBuf = await downloadBuffer(c.url, { timeout: 120000 });
                        videoLabel = c.label;
                        console.log(`✅ ${c.label} OK (${formatSize(videoBuf.length)})`);
                        break;
                    } catch (err) { console.warn(`⚠️ ${c.label}:`, err.message); }
                }

                if (videoBuf) {
                    const videoCaption = `🎬 *TikTok Video (${videoLabel})*\n\n👤 @${data.author}\n🎵 ${(data.musicTitle || '').substring(0, 50)}\n⏱️ ${formatDuration(data.duration)}\n📦 ${formatSize(videoBuf.length)}\n\n_⚡ Zenitsu TikTok_`;

                    try {
                        await sock.sendMessage(from, {
                            video: videoBuf,
                            mimetype: 'video/mp4',
                            caption: videoCaption,
                            contextInfo: STYLE,
                        }, { quoted: msg });
                        console.log('✅ Video sent');
                    } catch (sendErr) {
                        console.warn('⚠️ video send failed → document:', sendErr.message);
                        try {
                            await sock.sendMessage(from, {
                                document: videoBuf,
                                mimetype: 'video/mp4',
                                fileName: `tiktok_${videoLabel}_${Date.now()}.mp4`,
                                caption: videoCaption,
                            }, { quoted: msg });
                            console.log('✅ Video as document');
                        } catch (docErr) { console.error('❌ doc fallback:', docErr.message); }
                    }
                    await delay(1200);
                } else {
                    await sock.sendMessage(from, {
                        text: '⚠️ *Video download failed*\n\nAll sources failed. Music will still be attempted.',
                        contextInfo: STYLE,
                    }, { quoted: msg });
                }
            }

            // ─── 6. Music ───
            if (data.musicUrl) {
                try {
                    console.log('🎵 Downloading music...');
                    const musicBuf = await downloadBuffer(data.musicUrl, { timeout: 60000 });
                    const baseName = (data.musicTitle || 'tiktok_music').replace(/[^a-zA-Z0-9_\-\s]/g, '').replace(/\s+/g, '_').substring(0, 60) || 'tiktok_music';

                    await sock.sendMessage(from, {
                        audio: musicBuf,
                        mimetype: 'audio/mpeg',
                        ptt: false,
                        fileName: `${baseName}.mp3`,
                    }, { quoted: msg });

                    await sock.sendMessage(from, {
                        text: `🎵 *TikTok Music*\n\n🎶 *Title:* ${data.musicTitle}\n👤 *Artist:* ${data.musicAuthor || 'Unknown'}\n📦 *Size:* ${formatSize(musicBuf.length)}\n\n_⚡ Zenitsu TikTok_`,
                        contextInfo: STYLE,
                    }, { quoted: msg });
                    console.log('✅ Music sent');
                } catch (err) { console.warn('⚠️ music:', err.message); }
            }

            if (msg?.key) await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});

        } catch (err) {
            console.error('❌ TikTok error:', err.message);
            if (msg?.key) await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            await sock.sendMessage(from, {
                text: `❌ *TikTok Download Failed*\n\n${err.message}\n\n_⚡ Try again with another link._`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};