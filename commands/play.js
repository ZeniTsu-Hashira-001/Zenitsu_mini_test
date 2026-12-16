// ./commands/play.js

const axios = require('axios');
const { fallbackRunner } = require('../utils/fallbackRunner');

// ═══════════════════════════════════════
// OPTIONAL DEPENDENCIES (graceful load)
// ═══════════════════════════════════════
let NodeID3 = null;
try {
    NodeID3 = require('node-id3');
    console.log('✅ node-id3 loaded');
} catch (_) {
    console.log('ℹ️ node-id3 not installed — ID3 tags will be skipped');
}

let ytSearch = null;
try {
    ytSearch = require('yt-search');
    console.log('✅ yt-search loaded');
} catch (_) {}

let vredenYt = null;
try {
    vredenYt = require('@vreden/youtube_scraper');
    console.log('✅ @vreden/youtube_scraper loaded');
} catch (_) {}

let ruhendScraper = null;
try {
    ruhendScraper = require('ruhend-scraper');
    console.log('✅ ruhend-scraper loaded');
} catch (_) {}

let socialDlMp3Cache = undefined;
async function getSocialDlMp3() {
    if (socialDlMp3Cache !== undefined) return socialDlMp3Cache;
    try {
        socialDlMp3Cache = require('social-dl/ytmp3');
        return socialDlMp3Cache;
    } catch (err) {
        if (err?.code === 'ERR_REQUIRE_ESM') {
            try {
                socialDlMp3Cache = await import('social-dl/ytmp3');
                return socialDlMp3Cache;
            } catch (_) {}
        }
        socialDlMp3Cache = null;
        return null;
    }
}

let prepareWAMessageMedia = null;
try {
    ({ prepareWAMessageMedia } = require('baileys'));
} catch (_) {
    try {
        ({ prepareWAMessageMedia } = require('@whiskeysockets/baileys'));
    } catch (_) {}
}

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════
const MAX_DURATION_SECONDS = 600;       // 10 min max
const MAX_FILE_SIZE_MB = 16;            // Limite audio WhatsApp
const MIN_AUDIO_BYTES = 10 * 1024;      // Évite les réponses vides/corrompues
const FALLBACK_THUMB = 'https://iili.io/COzVllj.jpg';
const SEARCH_TTL_MS = 5 * 60 * 1000;    // 5 minutes

// Cobalt optionnel (via variables d'environnement)
const COBALT_URL = process.env.COBALT_URL || '';
const COBALT_API_KEY = process.env.COBALT_API_KEY || '';

const activeSearches = new Map();

const STYLE = {
    forwardingScore: 350,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 202,
    },
};

const BROWSER_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Accept-Language': 'en-US,en;q=0.9,fr;q=0.8',
};

// ═══════════════════════════════════════
// UTILS
// ═══════════════════════════════════════
function parseDuration(str) {
    if (str === null || str === undefined || str === '') return 0;
    if (typeof str === 'number' && !Number.isNaN(str)) return Math.floor(str);

    const s = String(str).trim();
    if (/^\d+$/.test(s)) return parseInt(s, 10);

    const parts = s.split(':').map(p => parseInt(p, 10));
    if (parts.some(Number.isNaN)) return 0;

    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
}

function formatDuration(sec) {
    if (!sec || sec <= 0) return 'Unknown';
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

function truncate(str, max = 200) {
    if (!str) return '';
    const s = String(str).trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function isValidUrl(url) {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
}

function extractVideoId(url = '') {
    const m = String(url).match(/(?:v=|youtu\.be\/|shorts\/)([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : '';
}

function isMp3Buffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 4) return false;
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true; // ID3
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true;           // MPEG sync
    return false;
}

async function fetchCoverBuffer(candidates = []) {
    const urls = [...new Set(candidates.filter(isValidUrl))];
    for (const url of urls) {
        try {
            const res = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: 12000,
                maxRedirects: 5,
                headers: {
                    ...BROWSER_HEADERS,
                    Accept: 'image/jpeg,image/png,image/webp,image/*,*/*',
                },
            });
            const ct = String(res.headers?.['content-type'] || '').toLowerCase();
            const buf = Buffer.from(res.data);
            if (buf.length > 500 && buf.length < 2 * 1024 * 1024 && (!ct || ct.includes('image'))) {
                return { buffer: buf, mime: ct.includes('png') ? 'image/png' : 'image/jpeg', url };
            }
        } catch (err) {
            console.log(`⚠️ Cover fetch failed (${url.slice(0, 60)}): ${err.message}`);
        }
    }
    return null;
}

async function downloadAudioBuffer(downloadUrl, extraHeaders = {}) {
    const res = await axios.get(downloadUrl, {
        responseType: 'arraybuffer',
        timeout: 120000,
        maxRedirects: 5,
        headers: {
            ...BROWSER_HEADERS,
            Accept: 'audio/mpeg,audio/mp4,audio/*;q=0.9,*/*;q=0.5',
            ...extraHeaders,
        },
    });

    const contentType = String(res.headers?.['content-type'] || '').toLowerCase();
    if (contentType.includes('text/html') || contentType.includes('application/json')) {
        throw new Error(`Invalid content-type received (${contentType})`);
    }

    const buf = Buffer.from(res.data);
    if (buf.length < MIN_AUDIO_BYTES) {
        throw new Error(`Audio buffer too small (${buf.length} bytes)`);
    }

    const sizeMB = buf.length / 1048576;
    if (sizeMB > MAX_FILE_SIZE_MB) {
        throw new Error(`File too large (${sizeMB.toFixed(1)} MB > ${MAX_FILE_SIZE_MB} MB)`);
    }

    return { buffer: buf, sizeMB, contentType };
}

// ═══════════════════════════════════════
// SEARCH APIs
// ═══════════════════════════════════════
const SEARCH_APIS = [
    ...(ytSearch ? [{
        name: 'yt-search (Local)',
        fn: async (q) => {
            const r = await ytSearch(q);
            return (r?.videos || []).map(v => ({
                title: v.title || '',
                url: v.url || `https://youtube.com/watch?v=${v.videoId}`,
                videoId: v.videoId || '',
                duration: v.timestamp || '',
                durationSeconds: v.seconds || parseDuration(v.timestamp),
                views: v.views?.toString() || '',
                thumbnail: v.thumbnail || v.image || '',
                channel: v.author?.name || '',
                channelUrl: v.author?.url || '',
                uploadedAt: v.ago || '',
                source: 'yt-search',
            }));
        },
    }] : []),
    ...(vredenYt ? [{
        name: 'VredenScraper',
        fn: async (q) => {
            const res = await vredenYt.search(q);
            const list = res?.results || res?.videos || (Array.isArray(res) ? res : []);
            return list.map(r => ({
                title: r.title || '',
                url: r.url || `https://youtube.com/watch?v=${r.videoId}`,
                videoId: r.videoId || extractVideoId(r.url),
                duration: r.timestamp || r.duration?.timestamp || '',
                durationSeconds: r.seconds || r.duration?.seconds || parseDuration(r.timestamp),
                views: r.views?.toString() || '',
                thumbnail: r.thumbnail || r.image || '',
                channel: r.author?.name || '',
                channelUrl: r.author?.url || '',
                uploadedAt: r.ago || '',
                source: 'VredenScraper',
            }));
        },
    }] : []),
    {
        name: 'Siputzx',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://api.siputzx.my.id/api/s/youtube?query=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            const list = data?.data || [];
            return list.map(r => ({
                title: r.title || '',
                url: r.url || `https://youtube.com/watch?v=${r.videoId || r.id}`,
                videoId: r.videoId || r.id || extractVideoId(r.url),
                duration: r.timestamp || r.duration || '',
                durationSeconds: r.seconds || parseDuration(r.timestamp || r.duration),
                views: r.views?.toString() || '',
                thumbnail: r.thumbnail || r.image || '',
                channel: r.author?.name || r.channel || '',
                channelUrl: r.author?.url || '',
                uploadedAt: r.ago || '',
                source: 'Siputzx',
            }));
        },
    },
    {
        name: 'NexRay',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://api.nexray.eu.cc/search/youtube?q=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            return (data?.result || []).map(r => ({
                title: r.title || '',
                url: r.url || `https://youtube.com/watch?v=${r.id}`,
                videoId: r.id || '',
                duration: r.duration || '',
                durationSeconds: r.seconds || parseDuration(r.duration),
                views: r.views || '',
                thumbnail: r.image_url || '',
                channel: r.channel || '',
                channelUrl: r.channel_url || '',
                description: r.description || '',
                uploadedAt: r.upload_at || '',
                source: 'NexRay',
            }));
        },
    },
    {
        name: 'DavidCyril',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://apis.davidcyriltech.my.id/youtube/search?query=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            return (data?.results || []).map(r => ({
                title: r.title || '',
                url: `https://youtube.com/watch?v=${r.videoId}`,
                videoId: r.videoId || '',
                duration: r.duration || '',
                durationSeconds: parseDuration(r.duration),
                views: r.views?.toString() || '',
                thumbnail: r.thumbnail || '',
                channel: r.author?.name || r.channel || '',
                channelUrl: r.author?.url || '',
                description: r.description || '',
                uploadedAt: r.ago || '',
                source: 'DavidCyril',
            }));
        },
    },
    {
        name: 'Yupra',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://api.yupra.my.id/api/search/youtube?q=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            return (data?.results || []).map(r => ({
                title: r.title || '',
                url: r.url || `https://www.youtube.com/watch?v=${r.videoId}`,
                videoId: r.videoId || '',
                duration: r.duration || '',
                durationSeconds: r.seconds || parseDuration(r.duration),
                views: r.views || '',
                thumbnail: r.image_url || r.thumbnail || '',
                channel: r.author?.name || r.channel || '',
                channelUrl: r.author?.url || '',
                description: r.description || '',
                uploadedAt: r.ago || '',
                source: 'Yupra',
            }));
        },
    },
    {
        name: 'ZellAPI',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://zellapi.autos/search/youtube?q=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            return (data?.result || []).map(r => ({
                title: r.title || '',
                url: r.url || `https://youtube.com/watch?v=${r.id}`,
                videoId: r.id || '',
                duration: r.duration || '',
                durationSeconds: parseDuration(r.duration),
                views: r.views || '',
                thumbnail: r.thumbnail || r.image_url || '',
                channel: r.channel || '',
                channelUrl: r.channel_url || '',
                description: r.description || '',
                uploadedAt: r.upload_at || '',
                source: 'ZellAPI',
            }));
        },
    },
    {
        name: 'GiftedTech',
        fn: async (q) => {
            const { data } = await axios.get(
                `https://api.giftedtech.co.ke/api/search/yts?apikey=gifted&query=${encodeURIComponent(q)}`,
                { timeout: 15000, headers: BROWSER_HEADERS }
            );
            const results = data?.result || data?.results || (Array.isArray(data) ? data : []);
            return results.map(r => ({
                title: r.title || r.name || '',
                url: r.url || r.link || '',
                videoId: r.videoId || r.video_id || extractVideoId(r.url || r.link),
                duration: r.duration || r.timestamp || '',
                durationSeconds: parseDuration(r.duration || r.timestamp),
                views: r.views || r.view_count || '',
                thumbnail: r.image_url || r.thumbnail || '',
                channel: r.author?.name || r.channel || '',
                channelUrl: r.author?.url || '',
                description: r.description || '',
                uploadedAt: r.ago || '',
                source: 'GiftedTech',
            }));
        },
    },
    ...(ruhendScraper?.ytsearch ? [{
        name: 'RuhendSearch',
        fn: async (q) => {
            const { video } = await ruhendScraper.ytsearch(q);
            return (video || []).map(v => ({
                title: v.title || '',
                url: v.url || '',
                videoId: extractVideoId(v.url),
                duration: v.durationH || '',
                durationSeconds: parseDuration(v.durationH),
                views: v.view?.toString() || '',
                thumbnail: v.thumbnail || '',
                channel: v.authorName || v.author || '',
                uploadedAt: v.publishedTime || '',
                source: 'RuhendSearch',
            }));
        },
    }] : []),
];

// ═══════════════════════════════════════
// DOWNLOAD APIs (résolution + téléchargement atomiques)
// ═══════════════════════════════════════
const DOWNLOAD_RESOLVERS = [
    ...(COBALT_URL ? [{
        name: 'Cobalt V10',
        resolve: async (url) => {
            const headers = {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                ...(COBALT_API_KEY ? { Authorization: `Api-Key ${COBALT_API_KEY}` } : {}),
            };
            const { data } = await axios.post(
                COBALT_URL,
                {
                    url,
                    downloadMode: 'audio',
                    audioFormat: 'mp3',
                    audioBitrate: '128',
                    localProcessing: 'disabled',
                    youtubeBetterAudio: true,
                },
                { timeout: 30000, headers }
            );
            if (data?.status === 'error') {
                throw new Error(data?.error?.code || 'Cobalt error');
            }
            if (data?.status !== 'tunnel' && data?.status !== 'redirect') {
                throw new Error(`Unsupported Cobalt status: ${data?.status}`);
            }
            return {
                downloadUrl: data?.url || '',
                title: '',
                artist: '',
                thumbnail: '',
            };
        },
    }] : []),
    ...(vredenYt ? [{
        name: 'VredenScraper',
        resolve: async (url) => {
            const res = await vredenYt.ytmp3(url, 128);
            const r = res?.download || res?.result || res || {};
            return {
                downloadUrl: r.url || r.downloadUrl || r.dl_url || '',
                title: res?.metadata?.title || r.title || '',
                artist: res?.metadata?.author?.name || r.artist || '',
                thumbnail: res?.metadata?.thumbnail || r.thumbnail || '',
            };
        },
    }] : []),
    {
        name: 'social-dl (yt-dlp)',
        resolve: async (url) => {
            const mod = await getSocialDlMp3();
            if (!mod?.youtubeMp3Dl) {
                throw new Error('social-dl/ytmp3 not installed');
            }
            const res = await mod.youtubeMp3Dl(url);
            const formatUrl =
                res?.downloadUrl ||
                res?.url ||
                res?.audio ||
                res?.formats?.[0]?.url ||
                '';
            return {
                downloadUrl: formatUrl,
                title: res?.title || '',
                artist: res?.author || res?.channel || '',
                thumbnail: res?.thumbnail || '',
            };
        },
    },
    {
        name: 'Siputzx YTMP3',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.siputzx.my.id/api/d/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const d = data?.data || data?.result || {};
            return {
                downloadUrl: d.dl || d.url || d.downloadUrl || d.link || d.audio || '',
                title: d.title || '',
                artist: d.author || d.artist || '',
                thumbnail: d.thumbnail || '',
            };
        },
    },
    {
        name: 'NexRay YTPlay',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.nexray.eu.cc/downloader/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.url || '',
                title: r.title || '',
                artist: r.channel || '',
                thumbnail: r.thumbnail || '',
                duration: r.seconds || 0,
            };
        },
    },
    {
        name: 'Sylphy V1 ultra',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://sylphyy.xyz/download/ytdl?url=${encodeURIComponent(url)}&mode=mp3&api_key=sylph-ebe16eb2`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.dl_url || '',
                title: r.title || '',
                thumbnail: r.thumb || '',
            };
        },
    },
    {
        name: 'Sylphy V1',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://sylphyy.xyz/download/ytmp3?url=${encodeURIComponent(url)}&api_key=sylph-ebe16eb2`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.dl_url || '',
                title: r.title || '',
                artist: r.author || '',
            };
        },
    },
    {
        name: 'NeoSoft',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.neosoft.best/api/downloader/youtube-play?q=${encodeURIComponent(url)}&type=mp3`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            return {
                downloadUrl: data?.download || '',
                title: data?.title || '',
                artist: data?.artist || '',
                thumbnail: data?.thumbnail || '',
                duration: data?.duration || 0,
            };
        },
    },
    {
        name: 'NexRay AIO',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.nexray.eu.cc/downloader/aio?url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.url || '',
                title: r.title || '',
                artist: r.channel || '',
                thumbnail: r.thumbnail || '',
                duration: r.seconds || 0,
            };
        },
    },
    {
        name: 'DavidCyril YTMP3',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://apis.davidcyriltech.my.id/download/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.download_url || '',
                title: r.title || '',
                artist: r.author || '',
                thumbnail: r.thumbnail || '',
            };
        },
    },
    {
        name: 'Sylphy V2',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://sylphyy.xyz/download/v2/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.dl_url || '',
                title: r.title || '',
                artist: r.artist || '',
                thumbnail: r.thumbnail || '',
            };
        },
    },
    {
        name: 'PrinceTech',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.princetechn.com/api/download/ytmp3?apikey=prince&url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || {};
            return {
                downloadUrl: r.download_url || r.url || '',
                title: r.title || '',
                artist: r.artist || '',
                thumbnail: r.thumbnail || '',
            };
        },
    },
    {
        name: 'GiftedTech',
        resolve: async (url) => {
            const { data } = await axios.get(
                `https://api.giftedtech.co.ke/api/download/ytmp3?apikey=gifted&url=${encodeURIComponent(url)}`,
                { timeout: 35000, headers: BROWSER_HEADERS }
            );
            const r = data?.result || data || {};
            return {
                downloadUrl: r.download_url || r.url || r.link || '',
                title: r.title || '',
                artist: r.artist || '',
                thumbnail: r.thumbnail || '',
            };
        },
    },
];

// Chaque provider exécute la résolution ET le téléchargement binaire :
// un 403 sur l'URL audio finale bascule automatiquement vers l'API suivante.
const DOWNLOAD_PROVIDERS = DOWNLOAD_RESOLVERS.map(api => ({
    name: api.name,
    fn: async (trackUrl) => {
        const meta = await api.resolve(trackUrl);
        if (!meta?.downloadUrl || !isValidUrl(meta.downloadUrl)) {
            throw new Error('Missing or invalid download URL');
        }
        const dl = await downloadAudioBuffer(meta.downloadUrl);
        return {
            ...meta,
            audioBuffer: dl.buffer,
            sizeMB: dl.sizeMB,
            contentType: dl.contentType,
        };
    },
}));

// ═══════════════════════════════════════
// ID3 TAGGING
// ═══════════════════════════════════════
function tagMp3WithMetadata(audioBuffer, metadata, cover) {
    if (!NodeID3 || !isMp3Buffer(audioBuffer)) {
        if (NodeID3 && !isMp3Buffer(audioBuffer)) {
            console.log('ℹ️ Non-MP3 container detected — skipping ID3 write');
        }
        return audioBuffer;
    }

    try {
        const tags = {
            title: truncate(metadata.title, 100),
            artist: truncate(metadata.artist, 100),
            album: 'Zenitsu Music',
            comment: {
                language: 'eng',
                text: 'Downloaded by Zenitsu Bot',
            },
        };

        if (cover?.buffer && cover.buffer.length < 1024 * 1024) {
            tags.image = {
                mime: cover.mime || 'image/jpeg',
                type: { id: 3, name: 'front cover' },
                description: 'Cover',
                imageBuffer: cover.buffer,
            };
        }

        const tagged = NodeID3.write(tags, audioBuffer);
        if (Buffer.isBuffer(tagged) && tagged.length > MIN_AUDIO_BYTES) {
            console.log(`✅ ID3 tags applied: ${tags.title} by ${tags.artist}`);
            return tagged;
        }
        return audioBuffer;
    } catch (err) {
        console.log(`⚠️ ID3 tagging failed: ${err.message}`);
        return audioBuffer;
    }
}

// ═══════════════════════════════════════
// WHATSAPP COVER CARD HELPER
// ═══════════════════════════════════════
async function sendTrackHeaderCard(sock, jid, msg, { title, summary, sourceUrl, cover }) {
    // 1) Méthode recommandée contre les restrictions externalAdReply (Issue #2544)
    if (
        prepareWAMessageMedia &&
        cover?.buffer &&
        typeof sock.relayMessage === 'function' &&
        typeof sock.waUploadToServer === 'function'
    ) {
        try {
            const media = await prepareWAMessageMedia(
                { image: cover.buffer },
                { upload: sock.waUploadToServer, mediaTypeOverride: 'thumbnail-link' }
            );
            const thumb = media?.imageMessage;
            if (thumb) {
                const content = {
                    extendedTextMessage: {
                        text: summary,
                        matchedText: sourceUrl || 'https://youtube.com',
                        title: truncate(title, 80),
                        description: 'Zenitsu Music Downloader',
                        previewType: 0,
                        jpegThumbnail: thumb.jpegThumbnail?.toString('base64') ?? cover.buffer.toString('base64'),
                        thumbnailDirectPath: thumb.directPath,
                        thumbnailSha256: thumb.fileSha256?.toString('base64') ?? '',
                        thumbnailEncSha256: thumb.fileEncSha256?.toString('base64') ?? '',
                        mediaKey: thumb.mediaKey?.toString('base64') ?? '',
                        mediaKeyTimestamp: thumb.mediaKeyTimestamp,
                        thumbnailHeight: thumb.height || 360,
                        thumbnailWidth: thumb.width || 480,
                        inviteLinkGroupTypeV2: 0,
                    },
                };
                await sock.relayMessage(jid, content, {});
                return;
            }
        } catch (err) {
            console.log(`⚠️ thumbnail-link relay failed, falling back to image header: ${err.message}`);
        }
    }

    // 2) Fallback garanti : message image avec légende
    if (cover?.buffer) {
        try {
            await sock.sendMessage(jid, {
                image: cover.buffer,
                caption: summary,
            }, { quoted: msg });
            return;
        } catch (err) {
            console.log(`⚠️ Image summary failed: ${err.message}`);
        }
    }

    // 3) Ultime secours : texte simple
    await sock.sendMessage(jid, {
        text: summary,
        contextInfo: STYLE,
    }, { quoted: msg });
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════
module.exports = {
    name: 'play',
    aliases: ['ytmp', 'music1', 'song1', 'youtube1', 'yts1', 'yta'],
    category: 'downloader',

    async execute({ sock, msg, args, jid }) {
        const senderJid = msg.key.participant || msg.key.remoteJid;
        const searchKey = `${jid}:${senderJid}`;
        const input = args.join(' ').trim();

        if (!input) {
            return sock.sendMessage(jid, {
                text:
                    '🎵 *YouTube Music Downloader*\n\n' +
                    '⚡ *Usage:*\n' +
                    '• `.play <song name>` — Search\n' +
                    '• `.play <number>` — Download result\n\n' +
                    '✨ *Examples:*\n' +
                    '• `.play Spectre Alan Walker`\n' +
                    '• `.play 1`\n\n' +
                    '🔄 Multiple sources with full fallback\n' +
                    '📁 Files tagged with cover + metadata',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─────────────────────────────────
        // Download by number
        // ─────────────────────────────────
        const numberMatch = input.match(/^(\d+)$/);
        if (numberMatch) {
            const selectedIndex = parseInt(numberMatch[1], 10) - 1;
            const stored = activeSearches.get(searchKey);

            if (!stored?.results?.length) {
                return sock.sendMessage(jid, {
                    text: '⚠️ *No active search.*\n\nUse `.play <song name>` first.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            if (Date.now() - stored.timestamp > SEARCH_TTL_MS) {
                activeSearches.delete(searchKey);
                return sock.sendMessage(jid, {
                    text: '⚠️ *Search expired.*\n\nPlease search again.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            if (selectedIndex < 0 || selectedIndex >= stored.results.length) {
                return sock.sendMessage(jid, {
                    text: `⚠️ *Invalid number.*\n\nChoose between 1 and ${stored.results.length}.`,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            const selected = stored.results[selectedIndex];
            return await downloadMusic(sock, msg, jid, selected);
        }

        // ─────────────────────────────────
        // Search via fallbackRunner
        // ─────────────────────────────────
        try { await sock.sendMessage(jid, { react: { text: '🔍', key: msg.key } }); } catch (_) {}

        let results = null;
        let searchSource = '';

        try {
            const searchRes = await fallbackRunner(SEARCH_APIS, {
                args: [input],
                delayBetweenMs: 200,
                validate: (res) => Array.isArray(res) && res.length > 0,
            });
            results = searchRes.result;
            searchSource = searchRes.provider;
        } catch (err) {
            console.error(`❌ Search failed: ${err.message}`);
        }

        if (!results?.length) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: '❌ *No results found.*\n\nTry different keywords.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const filtered = results.filter(r => !r.durationSeconds || r.durationSeconds <= MAX_DURATION_SECONDS);
        const final = (filtered.length >= 3 ? filtered : results).slice(0, 5);

        activeSearches.set(searchKey, { results: final, timestamp: Date.now() });

        const first = final[0];
        const vid = first.videoId || extractVideoId(first.url);
        const cover = await fetchCoverBuffer([
            first.thumbnail,
            vid ? `https://i.ytimg.com/vi/${vid}/hq720.jpg` : '',
            vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '',
            FALLBACK_THUMB,
        ]);

        let caption = `🎵 *YouTube Music Search*\n\n`;
        caption += `🔍 *Query:* ${truncate(input, 60)}\n`;
        caption += `🎼 *Source:* ${searchSource}\n`;
        caption += `📊 *Results:* ${final.length}\n`;
        caption += `\n━━━━━━━━━━━━━━━\n\n`;

        final.forEach((r, i) => {
            caption += `*${i + 1}.* ${truncate(r.title, 80)}\n`;
            if (r.channel) caption += `   📺 ${truncate(r.channel, 50)}\n`;
            if (r.durationSeconds) caption += `   ⏱ ${formatDuration(r.durationSeconds)}\n`;
            if (r.views) caption += `   👁 ${r.views}\n`;
            if (r.uploadedAt) caption += `   📅 ${r.uploadedAt}\n`;
            caption += `\n`;
        });

        caption += `━━━━━━━━━━━━━━━\n\n`;
        caption += `📌 *Reply:* \`.play <number>\`\n`;
        caption += `⏳ *Expires:* 5 minutes\n\n`;
        caption += `⚡ _Powered by Zenitsu AI_`;

        try {
            if (cover?.buffer) {
                await sock.sendMessage(jid, {
                    image: cover.buffer,
                    caption,
                }, { quoted: msg });
            } else {
                await sock.sendMessage(jid, {
                    text: caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
        } catch (sendErr) {
            console.log(`⚠️ Search display error: ${sendErr.message}`);
            await sock.sendMessage(jid, { text: caption }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        setTimeout(() => {
            const stored = activeSearches.get(searchKey);
            if (stored && Date.now() - stored.timestamp >= SEARCH_TTL_MS) {
                activeSearches.delete(searchKey);
            }
        }, SEARCH_TTL_MS + 1000);
    },
};

// ═══════════════════════════════════════
// DOWNLOAD MUSIC
// ═══════════════════════════════════════
async function downloadMusic(sock, msg, jid, track) {
    const progressMsg = await sock.sendMessage(jid, {
        text:
            `⏳ *Preparing download...*\n\n` +
            `🎵 *Track:* ${truncate(track.title, 80)}\n` +
            `📺 *Channel:* ${truncate(track.channel || 'Unknown', 60)}\n` +
            `⏱ *Duration:* ${formatDuration(track.durationSeconds)}\n\n` +
            `_Please wait..._`,
        contextInfo: STYLE,
    }, { quoted: msg });

    try { await sock.sendMessage(jid, { react: { text: '⬇️', key: msg.key } }); } catch (_) {}

    let dlResult = null;
    let usedApi = '';

    try {
        const res = await fallbackRunner(DOWNLOAD_PROVIDERS, {
            args: [track.url],
            delayBetweenMs: 300,
            validate: (r) => Boolean(r && Buffer.isBuffer(r.audioBuffer) && r.audioBuffer.length >= MIN_AUDIO_BYTES),
        });
        dlResult = res.result;
        usedApi = res.provider;
    } catch (err) {
        console.error(`❌ All download providers failed:\n${err.message}`);
        try { await sock.sendMessage(jid, { delete: progressMsg.key }); } catch (_) {}
        try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}

        return sock.sendMessage(jid, {
            text:
                '❌ *All download sources failed.*\n\n' +
                '💡 *Try:*\n' +
                '• A different song\n' +
                '• A shorter video (<10 min)\n' +
                '• Again in a few minutes',
            contextInfo: STYLE,
        }, { quoted: msg });
    }

    const title = dlResult.title || track.title || 'Unknown';
    const artist = dlResult.artist || track.channel || 'YouTube Music';
    const duration = track.durationSeconds || dlResult.duration || 0;
    const vid = track.videoId || extractVideoId(track.url);

    const cover = await fetchCoverBuffer([
        dlResult.thumbnail,
        track.thumbnail,
        vid ? `https://i.ytimg.com/vi/${vid}/hq720.jpg` : '',
        vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : '',
        FALLBACK_THUMB,
    ]);

    const taggedBuffer = tagMp3WithMetadata(dlResult.audioBuffer, { title, artist }, cover);
    const audioMime = isMp3Buffer(taggedBuffer) ? 'audio/mpeg' : (dlResult.contentType || 'audio/mp4');
    const fileExt = audioMime.includes('mp4') || audioMime.includes('m4a') ? 'm4a' : 'mp3';

    try {
        console.log(`📤 Sending audio via ${usedApi}: ${title}`);

        const audioMessagePayload = {
            audio: taggedBuffer,
            mimetype: audioMime,
            ptt: false,
            fileName: `${truncate(title, 60)}.${fileExt}`,
        };

        if (cover?.buffer) {
            audioMessagePayload.contextInfo = {
                externalAdReply: {
                    title: truncate(title, 100),
                    body: truncate(artist, 100),
                    thumbnail: cover.buffer,
                    thumbnailUrl: cover.url,
                    sourceUrl: track.url || '',
                    mediaType: 1,
                    renderLargerThumbnail: true,
                    showAdAttribution: true,
                },
            };
        }

        await sock.sendMessage(jid, audioMessagePayload, { quoted: msg });

        try { await sock.sendMessage(jid, { delete: progressMsg.key }); } catch (_) {}

        const summary =
            `🎵 *${truncate(title, 80)}*\n` +
            `🎤 ${truncate(artist, 60)}\n` +
            `⏱ ${formatDuration(duration)} • 📦 ${dlResult.sizeMB.toFixed(2)} MB\n` +
            `🔧 ${usedApi}`;

        await sendTrackHeaderCard(sock, jid, msg, {
            title,
            summary,
            sourceUrl: track.url || '',
            cover,
        });

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    } catch (err) {
        console.log(`❌ Send error: ${err.message}`);
        try { await sock.sendMessage(jid, { delete: progressMsg.key }); } catch (_) {}
        try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
        return sock.sendMessage(jid, {
            text: `❌ *Failed to send audio.*\n\n⚠️ ${err.message}`,
            contextInfo: STYLE,
        }, { quoted: msg });
    }
}
