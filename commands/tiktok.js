'use strict';

const axios = require('axios');

// ═══════════════════════════════════════
// STYLE CYBERNOVA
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
// USER AGENT & HEADERS
// ═══════════════════════════════════════
function generateUserAgent() {
    const browsers = [
        { name: 'Chrome', version: '131.0.0.0', engine: 'AppleWebKit/537.36' },
        { name: 'Chrome', version: '130.0.0.0', engine: 'AppleWebKit/537.36' },
        { name: 'Edge', version: '131.0.0.0', engine: 'AppleWebKit/537.36' },
        { name: 'Firefox', version: '132.0', engine: 'Gecko/20100101' },
    ];
    const platforms = [
        'Windows NT 10.0; Win64; x64',
        'X11; Linux x86_64',
        'Macintosh; Intel Mac OS X 10_15_7',
    ];

    const browser = browsers[Math.floor(Math.random() * browsers.length)];
    const platform = platforms[Math.floor(Math.random() * platforms.length)];

    if (browser.name === 'Firefox') {
        return `Mozilla/5.0 (${platform}; rv:${browser.version}) Gecko/20100101 Firefox/${browser.version}`;
    }
    return `Mozilla/5.0 (${platform}) ${browser.engine} (KHTML, like Gecko) ${browser.name}/${browser.version} Safari/${browser.engine}`;
}

function getHeaders(referer = 'https://www.tiktok.com/') {
    return {
        'User-Agent': generateUserAgent(),
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9,fr;q=0.8',
        'Referer': referer,
        'Connection': 'keep-alive',
    };
}

// ═══════════════════════════════════════
// FONCTIONS UTILITAIRES
// ═══════════════════════════════════════
function formatNumber(num) {
    const n = Number(num);
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(2) + 'B';
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + 'M';
    if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K';
    return String(n);
}

function formatDuration(seconds) {
    const s = Number(seconds);
    if (!Number.isFinite(s) || s <= 0) return '0s';
    const min = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return min > 0 ? `${min}m ${sec}s` : `${sec}s`;
}

function formatSize(bytes) {
    const b = Number(bytes);
    if (!Number.isFinite(b) || b <= 0) return 'Unknown';
    if (b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + ' MB';
    if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
    return `${b} B`;
}

function formatDate(unixSec) {
    const ts = Number(unixSec);
    if (!Number.isFinite(ts) || ts <= 0) return 'N/A';
    return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidUrl(u) {
    if (!u || typeof u !== 'string') return false;
    try {
        const parsed = new URL(u);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch (_) {
        return false;
    }
}

async function downloadBuffer(url, timeout = 45000, referer = 'https://www.tiktok.com/') {
    if (!isValidUrl(url)) throw new Error('Invalid media URL');
    const response = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        headers: getHeaders(referer),
        maxRedirects: 5,
    });

    const contentType = String(response.headers['content-type'] || '').toLowerCase();
    const buffer = Buffer.from(response.data);

    if (!buffer || buffer.length < 512) {
        throw new Error('Downloaded file is empty or too small');
    }
    if (contentType.includes('text/html')) {
        throw new Error('Received HTML instead of media file');
    }

    return buffer;
}

function normalizePayload(raw, apiName) {
    const images = Array.isArray(raw.images)
        ? raw.images.filter(isValidUrl)
        : [];

    const hdVideo = isValidUrl(raw.hdVideoUrl) ? raw.hdVideoUrl : null;
    const noWmVideo = isValidUrl(raw.noWmVideoUrl) ? raw.noWmVideoUrl : null;
    const wmVideo = isValidUrl(raw.wmVideoUrl) ? raw.wmVideoUrl : null;

    const videoCandidates = [...new Set([hdVideo, noWmVideo, wmVideo].filter(Boolean))];
    const hasVideo = videoCandidates.length > 0;
    const hasImages = images.length > 0;

    if (!hasVideo && !hasImages) {
        throw new Error('No playable video or photo slides found in API response');
    }

    let watermarkLabel = 'Without Watermark';
    if (hdVideo) watermarkLabel = 'HD Without Watermark';
    else if (noWmVideo) watermarkLabel = 'No Watermark';
    else if (wmVideo) watermarkLabel = 'With Watermark';

    return {
        api: apiName,
        type: hasImages ? 'images' : 'video',
        id: raw.id || 'N/A',
        region: raw.region || 'N/A',
        createTime: raw.createTime || 0,
        title: (raw.title || 'No title').trim(),
        author: raw.author || 'Unknown',
        authorName: raw.authorName || 'Unknown',
        authorId: raw.authorId || 'N/A',
        authorAvatar: isValidUrl(raw.authorAvatar) ? raw.authorAvatar : null,
        likes: raw.likes ?? 0,
        comments: raw.comments ?? 0,
        shares: raw.shares ?? 0,
        views: raw.views ?? 0,
        downloads: raw.downloads ?? 0,
        collects: raw.collects ?? 0,
        duration: raw.duration ?? 0,
        size: raw.size ?? 0,
        wmSize: raw.wmSize ?? 0,
        musicTitle: raw.musicTitle || 'Unknown music',
        musicAuthor: raw.musicAuthor || 'Unknown',
        musicOriginal: Boolean(raw.musicOriginal),
        musicUrl: isValidUrl(raw.musicUrl) ? raw.musicUrl : null,
        coverUrl: isValidUrl(raw.coverUrl) ? raw.coverUrl : null,
        originCoverUrl: isValidUrl(raw.originCoverUrl) ? raw.originCoverUrl : null,
        videoCandidates,
        images,
        watermarkLabel,
    };
}

// ═══════════════════════════════════════
// SOURCES / APIs TIKTOK (avec vérification)
// ═══════════════════════════════════════
const TIKTOK_APIS = [
    {
        name: 'TikWM-API',
        async fetch(url) {
            const form = new URLSearchParams({
                url,
                count: '12',
                cursor: '0',
                web: '1',
                hd: '1',
            });

            const response = await axios.post('https://www.tikwm.com/api/', form.toString(), {
                timeout: 30000,
                headers: {
                    'User-Agent': generateUserAgent(),
                    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                    'Accept': 'application/json, text/javascript, */*; q=0.01',
                    'Origin': 'https://www.tikwm.com',
                    'Referer': 'https://www.tikwm.com/',
                },
            });

            if (typeof response.data !== 'object' || response.data === null) {
                throw new Error('Non-JSON response from TikWM');
            }
            if (response.data.code !== 0 || !response.data.data) {
                throw new Error(response.data.msg || 'TikWM returned unsuccessful status');
            }

            const d = response.data.data;
            return normalizePayload({
                id: d.id,
                region: d.region,
                createTime: d.create_time,
                title: d.title,
                author: d.author?.unique_id,
                authorName: d.author?.nickname,
                authorId: d.author?.id,
                authorAvatar: d.author?.avatar,
                likes: d.digg_count,
                comments: d.comment_count,
                shares: d.share_count,
                views: d.play_count,
                downloads: d.download_count,
                collects: d.collect_count,
                duration: d.duration,
                size: d.size,
                wmSize: d.wm_size,
                musicTitle: d.music_info?.title,
                musicAuthor: d.music_info?.author,
                musicOriginal: d.music_info?.original,
                musicUrl: d.music || d.music_info?.play,
                coverUrl: d.cover,
                originCoverUrl: d.origin_cover,
                hdVideoUrl: d.hdplay,
                noWmVideoUrl: d.play,
                wmVideoUrl: d.wmplay,
                images: d.images,
            }, 'TikWM-API');
        },
    },
    {
        name: 'TikTokCDN-API',
        async fetch(url) {
            const endpoint = `https://api.tiktokv.eu/aweme/v1/feed/?aweme_id=${encodeURIComponent(extractAwemeId(url) || '')}`;
            if (!extractAwemeId(url)) {
                throw new Error('No numeric video ID found for TikTokCDN fallback');
            }
            const response = await axios.get(endpoint, {
                timeout: 25000,
                headers: getHeaders(),
            });
            const details = response.data?.aweme_list?.[0];
            if (!details) throw new Error('Empty aweme_list');

            const playAddr = details.video?.play_addr?.url_list?.[0];
            const wmAddr = details.video?.download_addr?.url_list?.[0];
            const imgList = details.image_post_info?.images?.map((i) => i.display_image?.url_list?.[0]);

            return normalizePayload({
                id: details.aweme_id,
                region: details.region,
                createTime: details.create_time,
                title: details.desc,
                author: details.author?.unique_id,
                authorName: details.author?.nickname,
                authorId: details.author?.uid,
                authorAvatar: details.author?.avatar_thumb?.url_list?.[0],
                likes: details.statistics?.digg_count,
                comments: details.statistics?.comment_count,
                shares: details.statistics?.share_count,
                views: details.statistics?.play_count,
                downloads: details.statistics?.download_count,
                collects: details.statistics?.collect_count,
                duration: Math.round((details.video?.duration || 0) / 1000),
                musicTitle: details.music?.title,
                musicAuthor: details.music?.author,
                musicOriginal: details.music?.is_original,
                musicUrl: details.music?.play_url?.url_list?.[0],
                coverUrl: details.video?.cover?.url_list?.[0],
                originCoverUrl: details.video?.origin_cover?.url_list?.[0],
                noWmVideoUrl: playAddr,
                wmVideoUrl: wmAddr,
                images: imgList,
            }, 'TikTokCDN-API');
        },
    },
    {
        name: 'Cobalt-API',
        async fetch(url) {
            const response = await axios.post('https://api.cobalt.tools/', {
                url,
                videoQuality: '1080',
                audioFormat: 'mp3',
            }, {
                timeout: 30000,
                headers: {
                    'User-Agent': generateUserAgent(),
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                },
            });

            const body = response.data;
            if (!body || typeof body !== 'object') {
                throw new Error('Invalid Cobalt JSON response');
            }

            const streamUrl = body.url || body.picker?.[0]?.url;
            if (!streamUrl) {
                throw new Error(body.text || body.error?.code || 'Cobalt returned no stream URL');
            }

            const pickerImages = Array.isArray(body.picker)
                ? body.picker.filter((p) => p.type === 'photo' || p.type === 'image').map((p) => p.url)
                : [];

            return normalizePayload({
                title: body.filename || 'TikTok Media',
                noWmVideoUrl: pickerImages.length === 0 ? streamUrl : null,
                images: pickerImages,
            }, 'Cobalt-API');
        },
    },
];

function extractAwemeId(url) {
    const match = String(url).match(/(?:video|photo)\/(\d+)/i);
    return match ? match[1] : null;
}

async function extractDirectFromTikTok(url) {
    const response = await axios.get(url, {
        timeout: 30000,
        headers: getHeaders(),
        maxRedirects: 5,
    });

    const html = typeof response.data === 'string' ? response.data : '';
    const match = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!match) throw new Error('Rehydration JSON not found on TikTok page');

    const parsed = JSON.parse(match[1]);
    const item = parsed?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
    if (!item) throw new Error('Video item struct missing in TikTok page JSON');

    const imgList = item.imagePost?.images?.map((img) => img.imageURL?.urlList?.[0]);

    return normalizePayload({
        id: item.id,
        region: item.region,
        createTime: item.createTime,
        title: item.desc,
        author: item.author?.uniqueId,
        authorName: item.author?.nickname,
        authorId: item.author?.id,
        authorAvatar: item.author?.avatarLarger,
        likes: item.stats?.diggCount,
        comments: item.stats?.commentCount,
        shares: item.stats?.shareCount,
        views: item.stats?.playCount,
        downloads: item.stats?.downloadCount,
        collects: item.stats?.collectCount,
        duration: item.video?.duration,
        musicTitle: item.music?.title,
        musicAuthor: item.music?.authorName,
        musicOriginal: item.music?.original,
        musicUrl: item.music?.playUrl,
        coverUrl: item.video?.cover,
        originCoverUrl: item.video?.originCover,
        noWmVideoUrl: item.video?.playAddr,
        wmVideoUrl: item.video?.downloadAddr,
        images: imgList,
    }, 'Direct-Page-Extractor');
}

function buildFullInfoCaption(data) {
    return [
        '╭━━━━❲ *TIKTOK FULL DETAILS* ❳━━━━╮',
        '┃',
        `┃  📝 *Title:* ${data.title.slice(0, 220)}`,
        `┃  🆔 *Video ID:* ${data.id}`,
        `┃  🌍 *Region:* ${data.region}`,
        `┃  🗓️ *Published:* ${formatDate(data.createTime)}`,
        '┃',
        `┃  👤 *Author:* ${data.authorName} (@${data.author})`,
        `┃  🪪 *Author ID:* ${data.authorId}`,
        '┃',
        '┃  📊 *Statistics:*',
        `┃  • 👁️ Views: ${formatNumber(data.views)}`,
        `┃  • ❤️ Likes: ${formatNumber(data.likes)}`,
        `┃  • 💬 Comments: ${formatNumber(data.comments)}`,
        `┃  • 🔄 Shares: ${formatNumber(data.shares)}`,
        `┃  • ⭐ Favorites: ${formatNumber(data.collects)}`,
        `┃  • 📥 Downloads: ${formatNumber(data.downloads)}`,
        '┃',
        `┃  ⏱️ *Duration:* ${formatDuration(data.duration)}`,
        `┃  📦 *File Size:* ${formatSize(data.size || data.wmSize)}`,
        `┃  🎶 *Music:* ${data.musicTitle}`,
        `┃  🎤 *Music Artist:* ${data.musicAuthor}${data.musicOriginal ? ' (Original)' : ''}`,
        `┃  📁 *Format:* ${data.type === 'images' ? `Photo Carousel (${data.images.length})` : 'Video'}`,
        `┃  💧 *Quality:* ${data.watermarkLabel}`,
        `┃  🔧 *Source:* ${data.api}`,
        '┃',
        '╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯',
        '_⚡ Zenitsu TikTok Downloader • ©CybernovA_',
    ].join('\n');
}

async function sendVideoWithFallback(sock, from, msg, data) {
    let sent = false;

    // 1. Essai par Buffer (plus fiable avec les URLs signées TikTok CDN)
    for (const candidateUrl of data.videoCandidates) {
        try {
            const videoBuffer = await downloadBuffer(candidateUrl, 60000, 'https://www.tiktok.com/');
            await sock.sendMessage(from, {
                video: videoBuffer,
                mimetype: 'video/mp4',
                caption: `🎬 *TikTok Video*\n\n👤 @${data.author} • ⏱️ ${formatDuration(data.duration)}\n💧 ${data.watermarkLabel}\n\n_©CybernovA_`,
                contextInfo: STYLE,
            }, { quoted: msg });
            sent = true;
            break;
        } catch (e) {
            console.log(`⚠️ Video buffer attempt failed (${candidateUrl.slice(0, 60)}...): ${e.message}`);
        }
    }

    // 2. Repli direct par URL si le téléchargement buffer a échoué
    if (!sent && data.videoCandidates[0]) {
        await sock.sendMessage(from, {
            video: { url: data.videoCandidates[0] },
            mimetype: 'video/mp4',
            caption: `🎬 *TikTok Video*\n\n👤 @${data.author} • ⏱️ ${formatDuration(data.duration)}\n💧 ${data.watermarkLabel}\n\n_©CybernovA_`,
            contextInfo: STYLE,
        }, { quoted: msg });
    }
}

async function sendAudioTrack(sock, from, msg, data) {
    if (!data.musicUrl) return;

    try {
        const audioBuffer = await downloadBuffer(data.musicUrl, 45000, 'https://www.tiktok.com/');
        await sock.sendMessage(from, {
            audio: audioBuffer,
            mimetype: 'audio/mpeg',
            ptt: false,
            contextInfo: STYLE,
        }, { quoted: msg });
    } catch (e) {
        console.log(`⚠️ Audio buffer failed, trying direct URL: ${e.message}`);
        try {
            await sock.sendMessage(from, {
                audio: { url: data.musicUrl },
                mimetype: 'audio/mpeg',
                ptt: false,
                contextInfo: STYLE,
            }, { quoted: msg });
        } catch (urlErr) {
            console.log(`⚠️ Audio send failed completely: ${urlErr.message}`);
        }
    }
}

// ═══════════════════════════════════════
// COMMANDE PRINCIPALE
// ═══════════════════════════════════════
module.exports = {
    name: 'tiktok',
    aliases: ['tt', 'tik', 'tiktokdl'],
    category: 'downloader',
    description: 'Download TikTok videos, photo carousels, and audio with full metadata',

    async execute({ sock, msg, args, jid }) {
        const from = jid || msg?.key?.remoteJid;
        const url = args[0]?.trim();

        if (!from) return;

        if (!url || !/tiktok\.com/i.test(url)) {
            try { await sock.sendMessage(from, { react: { text: '❓', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(from, {
                text: '❌ *Usage:*\n`.tiktok <TikTok URL>`\n\n*Examples:*\n`.tiktok https://vm.tiktok.com/xxxxx`\n`.tiktok https://www.tiktok.com/@username/video/123456789`',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }); } catch (_) {}

        try {
            let data = null;

            for (const api of TIKTOK_APIS) {
                try {
                    data = await api.fetch(url);
                    if (data) break;
                } catch (err) {
                    console.log(`⚠️ [${api.name}] failed: ${err.message}`);
                }
                await delay(600);
            }

            if (!data) {
                data = await extractDirectFromTikTok(url);
            }

            const infoCaption = buildFullInfoCaption(data);
            const coverToSend = data.coverUrl || data.originCoverUrl || data.authorAvatar;

            // 1. Envoyer la photo de couverture + toutes les informations
            if (coverToSend) {
                try {
                    const coverBuffer = await downloadBuffer(coverToSend, 20000, 'https://www.tiktok.com/');
                    await sock.sendMessage(from, {
                        image: coverBuffer,
                        caption: infoCaption,
                        contextInfo: STYLE,
                    }, { quoted: msg });
                } catch (_) {
                    await sock.sendMessage(from, {
                        text: infoCaption,
                        contextInfo: STYLE,
                    }, { quoted: msg });
                }
            } else {
                await sock.sendMessage(from, {
                    text: infoCaption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            await delay(1200);

            // 2. Envoyer le contenu principal (toutes les photos OU la vidéo)
            if (data.type === 'images') {
                let sentCount = 0;
                for (let i = 0; i < data.images.length; i++) {
                    try {
                        const imgBuf = await downloadBuffer(data.images[i], 25000, 'https://www.tiktok.com/');
                        await sock.sendMessage(from, {
                            image: imgBuf,
                            caption: `📸 *Photo ${i + 1}/${data.images.length}*\n_©CybernovA_`,
                            contextInfo: STYLE,
                        });
                        sentCount++;
                        await delay(800);
                    } catch (imgErr) {
                        console.log(`⚠️ Photo ${i + 1} skipped: ${imgErr.message}`);
                    }
                }
                if (sentCount === 0) {
                    throw new Error('Failed to download carousel images');
                }
            } else {
                await sendVideoWithFallback(sock, from, msg, data);
                await delay(1200);
            }

            // 3. Envoyer l'audio ensuite
            await sendAudioTrack(sock, from, msg, data);

            // 4. Réaction et résumé final
            try { await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }); } catch (_) {}

            await delay(1000);
            await sock.sendMessage(from, {
                text: [
                    '✅ *TikTok Download Completed!*',
                    `• *Title:* ${data.title.slice(0, 80)}`,
                    `• *Author:* @${data.author}`,
                    `• *Type:* ${data.type === 'images' ? `${data.images.length} Photo(s)` : 'Video + Audio'}`,
                    `• *Views / Likes:* ${formatNumber(data.views)} / ${formatNumber(data.likes)}`,
                    `• *API Used:* ${data.api}`,
                    '\n_©CybernovA_',
                ].join('\n'),
                contextInfo: STYLE,
            }, { quoted: msg });
        } catch (err) {
            console.error('❌ TikTok command error:', err.message);
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            await sock.sendMessage(from, {
                text: `❌ *TikTok Download Failed*\n\n📌 *Reason:* ${err.message}\n\n💡 Make sure the link is valid and the post is public.\n_©CybernovA_`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};
