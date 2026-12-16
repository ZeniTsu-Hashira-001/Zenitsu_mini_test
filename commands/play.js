//commands/play.js
const axios = require('axios');
const { fallbackRunner } = require('../utils/fallbackRunner');

let NodeID3 = null;
try { NodeID3 = require('node-id3'); console.log('✅ node-id3 loaded'); }
catch (_) { console.log('ℹ️ node-id3 not installed'); }

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════
const MAX_DURATION_SEC = 600;
const MAX_FILE_MB = 16;
const FALLBACK_THUMB = 'https://iili.io/COzVllj.jpg';
const SEARCH_TTL = 5 * 60 * 1000;

const activeSearches = new Map();

const STYLE = {
    forwardingScore: 350, isForwarded: true,
    forwardedNewsletterMessageInfo: {
        newsletterJid: '120363425394543602@newsletter',
        newsletterName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
        serverMessageId: 202,
    },
};

// ═══════════════════════════════════════
// UTILS
// ═══════════════════════════════════════
function parseDuration(str) {
    if (!str) return 0;
    if (typeof str === 'number') return str;
    const m = String(str).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    return m ? (parseInt(m[1]) || 0) * 3600 + (parseInt(m[2]) || 0) * 60 + (parseInt(m[3]) || 0) : 0;
}
function formatDuration(sec) {
    if (!sec || sec <= 0) return 'Unknown';
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.floor(sec % 60);
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}
function truncate(s, max = 200) { return s?.length > max ? s.slice(0, max - 1) + '…' : (s || ''); }
function isValidUrl(u) { return typeof u === 'string' && /^https?:\/\//i.test(u); }

// ═══════════════════════════════════════
// SEARCH PROVIDERS (fallback chain)
// ═══════════════════════════════════════
const SEARCH_PROVIDERS = [
    {
        name: 'NexRay',
        fn: async (q) => {
            const { data } = await axios.get(`https://api.nexray.eu.cc/search/youtube?q=${encodeURIComponent(q)}`, { timeout: 15000 });
            return (data?.result || []).map(r => ({
                title: r.title || '', url: r.url || `https://youtube.com/watch?v=${r.id}`,
                videoId: r.id || '', duration: r.duration || '',
                durationSeconds: r.seconds || parseDuration(r.duration),
                views: r.views || '', thumbnail: r.image_url || '',
                channel: r.channel || '', uploadedAt: r.upload_at || '',
                source: 'NexRay',
            }));
        },
    },
    {
        name: 'DavidCyril',
        fn: async (q) => {
            const { data } = await axios.get(`https://apis.davidcyriltech.my.id/youtube/search?query=${encodeURIComponent(q)}`, { timeout: 15000 });
            return (data?.results || []).map(r => ({
                title: r.title || '', url: `https://youtube.com/watch?v=${r.videoId}`,
                videoId: r.videoId || '', duration: r.duration || '',
                durationSeconds: parseDuration(r.duration), views: r.views?.toString() || '',
                thumbnail: r.thumbnail || '', channel: r.author?.name || r.channel || '',
                uploadedAt: r.ago || '', source: 'DavidCyril',
            }));
        },
    },
    {
        name: 'Yupra',
        fn: async (q) => {
            const { data } = await axios.get(`https://api.yupra.my.id/api/search/youtube?q=${encodeURIComponent(q)}`, { timeout: 15000 });
            return (data?.results || []).map(r => ({
                title: r.title || '', url: r.url || `https://www.youtube.com/watch?v=${r.videoId}`,
                videoId: r.videoId || '', duration: r.duration || '',
                durationSeconds: r.seconds || parseDuration(r.duration),
                views: r.views || '', thumbnail: r.image_url || r.thumbnail || '',
                channel: r.author?.name || r.channel || '', uploadedAt: r.ago || '',
                source: 'Yupra',
            }));
        },
    },
    {
        name: 'ZellAPI',
        fn: async (q) => {
            const { data } = await axios.get(`https://zellapi.autos/search/youtube?q=${encodeURIComponent(q)}`, { timeout: 15000 });
            return (data?.result || []).map(r => ({
                title: r.title || '', url: r.url || `https://youtube.com/watch?v=${r.id}`,
                videoId: r.id || '', duration: r.duration || '',
                durationSeconds: parseDuration(r.duration), views: r.views || '',
                thumbnail: r.thumbnail || r.image_url || '', channel: r.channel || '',
                uploadedAt: r.upload_at || '', source: 'ZellAPI',
            }));
        },
    },
    {
        name: 'GiftedTech',
        fn: async (q) => {
            const { data } = await axios.get(`https://api.giftedtech.co.ke/api/search/yts?apikey=gifted&query=${encodeURIComponent(q)}`, { timeout: 15000 });
            let results = data?.result || data?.results || (Array.isArray(data) ? data : []);
            return results.map(r => ({
                title: r.title || r.name || '', url: r.url || r.link || '',
                videoId: r.videoId || r.video_id || '', duration: r.duration || r.timestamp || '',
                durationSeconds: parseDuration(r.duration || r.timestamp),
                views: r.views || r.view_count || '', thumbnail: r.image_url || r.thumbnail || '',
                channel: r.author?.name || r.channel || '', uploadedAt: r.ago || '',
                source: 'GiftedTech',
            }));
        },
    },
];

// ═══════════════════════════════════════
// DOWNLOAD PROVIDERS (fallback chain)
// ═══════════════════════════════════════
const DOWNLOAD_PROVIDERS = [
    {
        name: 'NexRay YTMP3',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.nexray.eu.cc/downloader/ytmp3?url=${encodeURIComponent(url)}`, { timeout: 40000 });
            const r = data?.result || {};
            if (!r.url) throw new Error('No download URL');
            return { downloadUrl: r.url, title: r.title || '', artist: r.channel || '', thumbnail: r.thumbnail || '', duration: r.seconds || 0 };
        },
    },
    {
        name: 'Sylphy V1 ultra',
        fn: async (url) => {
            const { data } = await axios.get(`https://sylphyy.xyz/download/ytdl?url=${encodeURIComponent(url)}&mode=mp3&api_key=sylph-ebe16eb2`, { timeout: 40000 });
            const r = data?.result || {};
            if (!r.dl_url) throw new Error('No dl_url');
            return { downloadUrl: r.dl_url, title: r.title || '', artist: '', thumbnail: r.thumb || '' };
        },
    },
    {
        name: 'DavidCyril YTMP3',
        fn: async (url) => {
            const { data } = await axios.get(`https://apis.davidcyriltech.my.id/download/ytmp3?url=${encodeURIComponent(url)}`, { timeout: 40000 });
            const r = data?.result || {};
            if (!r.download_url) throw new Error('No download_url');
            return { downloadUrl: r.download_url, title: r.title || '', artist: r.author || '', thumbnail: r.thumbnail || '' };
        },
    },
    {
        name: 'NeoSoft',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.neosoft.best/api/downloader/youtube-play?q=${encodeURIComponent(url)}&type=mp3`, { timeout: 40000 });
            if (!data?.download) throw new Error('No download');
            return { downloadUrl: data.download, title: data.title || '', artist: data.artist || '', thumbnail: data.thumbnail || '', duration: data.duration || 0 };
        },
    },
    {
        name: 'PrinceTech',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.princetechn.com/api/download/ytmp3?apikey=prince&url=${encodeURIComponent(url)}`, { timeout: 40000 });
            const r = data?.result || {};
            if (!r.download_url && !r.url) throw new Error('No URL');
            return { downloadUrl: r.download_url || r.url, title: r.title || '', artist: r.artist || '', thumbnail: r.thumbnail || '' };
        },
    },
    {
        name: 'GiftedTech',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.giftedtech.co.ke/api/download/ytmp3?apikey=gifted&url=${encodeURIComponent(url)}`, { timeout: 40000 });
            const r = data?.result || data || {};
            const dl = r.download_url || r.url || r.link;
            if (!dl) throw new Error('No URL');
            return { downloadUrl: dl, title: r.title || '', artist: r.artist || '', thumbnail: r.thumbnail || '' };
        },
    },
];

// ═══════════════════════════════════════
// ID3 TAGGING
// ═══════════════════════════════════════
async function tagMp3(buf, meta) {
    if (!NodeID3) return buf;
    try {
        const tags = { title: truncate(meta.title, 100), artist: truncate(meta.artist, 100), album: 'Zenitsu Music' };
        if (meta.coverUrl) {
            try {
                const cover = await axios.get(meta.coverUrl, { responseType: 'arraybuffer', timeout: 15000, headers: { 'User-Agent': 'Mozilla/5.0' } });
                const coverBuf = Buffer.from(cover.data);
                if (coverBuf.length > 0 && coverBuf.length < 1048576) {
                    tags.image = { mime: 'image/jpeg', type: { id: 3, name: 'front cover' }, description: 'Cover', imageBuffer: coverBuf };
                }
            } catch (_) {}
        }
        return NodeID3.write(tags, buf);
    } catch (err) { console.warn('⚠️ ID3 failed:', err.message); return buf; }
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════
module.exports = {
    name: 'play',
    aliases: ['ytmp', 'music1', 'song1', 'youtube1', 'yts1', 'yta'],
    category: 'downloader',

    async execute({ sock, msg, args, jid }) {
        const sender = msg.key.participant || msg.key.remoteJid;
        const input = args.join(' ').trim();

        if (!input) {
            return sock.sendMessage(jid, {
                text: '🎵 *YouTube Music Downloader*\n\n⚡ *Usage:*\n• `.play <song>` — Search\n• `.play <number>` — Download\n\n✨ *Examples:*\n• `.play Spectre Alan Walker`\n• `.play 1`',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Download by number ───
        const numMatch = input.match(/^(\d+)$/);
        if (numMatch) {
            const idx = parseInt(numMatch[1], 10) - 1;
            const stored = activeSearches.get(sender);
            if (!stored?.results?.length) return sock.sendMessage(jid, { text: '⚠️ No active search. Use `.play <song>` first.', contextInfo: STYLE }, { quoted: msg });
            if (Date.now() - stored.timestamp > SEARCH_TTL) { activeSearches.delete(sender); return sock.sendMessage(jid, { text: '⚠️ Search expired. Search again.', contextInfo: STYLE }, { quoted: msg }); }
            if (idx < 0 || idx >= stored.results.length) return sock.sendMessage(jid, { text: `⚠️ Invalid. Choose 1-${stored.results.length}.`, contextInfo: STYLE }, { quoted: msg });

            const track = stored.results[idx];
            return await downloadMusic(sock, msg, jid, track);
        }

        // ─── Search ───
        try { await sock.sendMessage(jid, { react: { text: '🔍', key: msg.key } }); } catch (_) {}

        let results, searchSource;
        try {
            const { result, provider } = await fallbackRunner(
                SEARCH_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(input) })),
                { stopOnFirstSuccess: true, delayBetweenMs: 400 }
            );
            results = result; searchSource = provider;
        } catch (err) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, { text: '❌ No results found. Try different keywords.', contextInfo: STYLE }, { quoted: msg });
        }

        const filtered = results.filter(r => !r.durationSeconds || r.durationSeconds <= MAX_DURATION_SEC);
        const final = (filtered.length >= 3 ? filtered : results).slice(0, 5);
        activeSearches.set(sender, { results: final, timestamp: Date.now() });

        // Build caption...
        let caption = `🎵 *YouTube Music Search*\n\n🔍 *Query:* ${truncate(input, 60)}\n🎼 *Source:* ${searchSource}\n📊 *Results:* ${final.length}\n\n━━━━━━━━━━━━━━━\n\n`;
        final.forEach((r, i) => {
            caption += `*${i + 1}.* ${truncate(r.title, 80)}\n`;
            if (r.channel) caption += `   📺 ${truncate(r.channel, 50)}\n`;
            if (r.durationSeconds) caption += `   ⏱ ${formatDuration(r.durationSeconds)}\n`;
            if (r.views) caption += `   👁 ${r.views}\n`;
            caption += `\n`;
        });
        caption += `━━━━━━━━━━━━━━━\n\n📌 *Reply:* \`.play <number>\`\n⏳ *Expires:* 5 minutes\n\n⚡ _Powered by Zenitsu AI_`;

        const thumb = final[0]?.thumbnail || FALLBACK_THUMB;
        try {
            await sock.sendMessage(jid, { image: { url: thumb }, caption, contextInfo: STYLE }, { quoted: msg });
        } catch { await sock.sendMessage(jid, { text: caption, contextInfo: STYLE }, { quoted: msg }); }

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        setTimeout(() => {
            const stored = activeSearches.get(sender);
            if (stored && Date.now() - stored.timestamp >= SEARCH_TTL) activeSearches.delete(sender);
        }, SEARCH_TTL + 1000);
    },
};

// ═══════════════════════════════════════
// DOWNLOAD MUSIC (avec fallback robuste)
// ═══════════════════════════════════════
async function downloadMusic(sock, msg, jid, track) {
    const progress = await sock.sendMessage(jid, {
        text: `⏳ *Preparing...*\n\n🎵 *Track:* ${truncate(track.title, 80)}\n⏱ *Duration:* ${formatDuration(track.durationSeconds)}\n\n_Please wait..._`,
        contextInfo: STYLE,
    }, { quoted: msg });

    try { await sock.sendMessage(jid, { react: { text: '⬇️', key: msg.key } }); } catch (_) {}

    // ─── 1. Download URL (fallback chain) ───
    let dlResult, usedApi;
    try {
        const { result, provider } = await fallbackRunner(
            DOWNLOAD_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(track.url) })),
            { stopOnFirstSuccess: true, delayBetweenMs: 500 }
        );
        dlResult = result; usedApi = provider;
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, { text: `❌ *All download sources failed.*\n\n💡 Try another song or shorter video.`, contextInfo: STYLE }, { quoted: msg });
    }

    // ─── 2. Download audio buffer ───
    let audioBuf;
    try {
        console.log(`📥 Downloading audio from ${dlResult.downloadUrl.substring(0, 80)}...`);
        const res = await axios.get(dlResult.downloadUrl, {
            responseType: 'arraybuffer', timeout: 120000, maxRedirects: 5,
            headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'audio/mpeg,audio/*,*/*' },
        });
        audioBuf = Buffer.from(res.data);
        const sizeMB = audioBuf.length / 1048576;
        if (sizeMB > MAX_FILE_MB) throw new Error(`File too large (${sizeMB.toFixed(1)} MB > ${MAX_FILE_MB} MB)`);
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, { text: `❌ *Failed to download audio.*\n\n⚠️ ${err.message}`, contextInfo: STYLE }, { quoted: msg });
    }

    const title = dlResult.title || track.title || 'Unknown';
    const artist = dlResult.artist || track.channel || 'YouTube Music';
    const thumbnail = dlResult.thumbnail || track.thumbnail || FALLBACK_THUMB;
    const duration = track.durationSeconds || dlResult.duration || 0;

    // ─── 3. ID3 + send ───
    const tagged = await tagMp3(audioBuf, { title, artist, coverUrl: thumbnail });

    try {
        await sock.sendMessage(jid, {
            audio: tagged, mimetype: 'audio/mpeg', ptt: false,
            fileName: `${truncate(title, 60)}.mp3`,
            contextInfo: {
                externalAdReply: {
                    title: truncate(title, 100), body: truncate(artist, 100),
                    thumbnailUrl: thumbnail, sourceUrl: track.url || '',
                    mediaType: 1, renderLargerThumbnail: true,
                },
            },
        }, { quoted: msg });

        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, {
            text: `🎵 *${truncate(title, 80)}*\n🎤 ${truncate(artist, 60)}\n⏱ ${formatDuration(duration)} • 📦 ${(audioBuf.length / 1048576).toFixed(2)} MB\n🔧 ${usedApi}`,
            contextInfo: STYLE,
        }, { quoted: msg });

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, { text: `❌ *Failed to send audio.*\n\n⚠️ ${err.message}`, contextInfo: STYLE }, { quoted: msg });
    }
}