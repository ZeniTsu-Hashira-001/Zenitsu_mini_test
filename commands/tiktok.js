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

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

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
// DOWNLOAD BUFFER (avec retry + fallback headers)
// ═══════════════════════════════════════
async function downloadBuffer(url, opts = {}) {
    const { timeout = 60000, maxRetries = 2, referer = 'https://www.tiktok.com/' } = opts;
    let lastErr = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        try {
            const res = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout,
                maxRedirects: 5,
                maxContentLength: 200 * 1024 * 1024,
                headers: {
                    'User-Agent': UA,
                    'Accept': '*/*',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Referer': referer,
                    'Origin': 'https://www.tiktok.com',
                },
            });
            const buf = Buffer.from(res.data);
            if (!buf || buf.length < 1024) throw new Error('File too small or empty');
            return buf;
        } catch (err) {
            lastErr = err;
            console.warn(`⚠️ download attempt ${attempt}/${maxRetries} failed: ${err.message}`);
            if (attempt < maxRetries) await delay(1000);
        }
    }
    throw lastErr || new Error('Download failed');
}

// ═══════════════════════════════════════
// PROVIDERS DE MÉTADONNÉES (fallback chain)
// ═══════════════════════════════════════

const META_PROVIDERS = [
    {
        name: 'TikWM',
        fn: async (url) => {
            const res = await axios.post('https://www.tikwm.com/api/', 
                new URLSearchParams({ url, count: '10', cursor: '0', web: '1', hd: '1' }).toString(),
                { timeout: 30000, headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json' } }
            );
            const d = res.data?.data;
            if (!d) throw new Error('No data');
            return {
                type: d.images?.length ? 'images' : 'video',
                title: d.title || 'No title',
                author: d.author?.unique_id || 'Unknown',
                authorName: d.author?.nickname || 'Unknown',
                likes: d.digg_count || 0, comments: d.comment_count || 0,
                shares: d.share_count || 0, downloads: d.download_count || 0,
                collects: d.collect_count || 0, views: d.play_count || 0,
                duration: d.duration || 0, size: d.size || 0,
                musicTitle: d.music_info?.title || 'Unknown',
                musicAuthor: d.music_info?.author || '',
                musicUrl: d.music || d.music_info?.play || null,
                coverUrl: d.cover || d.origin_cover || null,
                videoUrlHD: d.hdplay || null,
                videoUrl: d.play || null,
                videoUrlWM: d.wmplay || null,
                images: d.images || [],
            };
        },
    },
    {
        name: 'Yupra',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.yupra.my.id/api/downloader/tiktok?url=${encodeURIComponent(url)}`, { timeout: 25000, headers: { 'User-Agent': UA } });
            const r = data?.result || data;
            if (!r?.video && !r?.images) throw new Error('No media');
            return {
                type: r.images?.length ? 'images' : 'video',
                title: r.title || 'No title', author: r.author || 'Unknown',
                likes: r.likes || 0, comments: r.comments || 0, views: r.views || 0,
                duration: r.duration || 0, size: r.size || 0,
                musicTitle: r.music || 'Unknown', musicUrl: r.music_url || null,
                coverUrl: r.thumbnail || null,
                videoUrlHD: r.video_hd || null, videoUrl: r.video || null,
                videoUrlWM: r.video_wm || null, images: r.images || [],
            };
        },
    },
    {
        name: 'SnapTik',
        fn: async (url) => {
            const { data } = await axios.get(`https://api.snaptik.app/api/v1/tiktok?url=${encodeURIComponent(url)}`, { timeout: 25000, headers: { 'User-Agent': UA } });
            if (!data?.video) throw new Error('No video');
            return {
                type: 'video', title: data.title || 'No title', author: data.author || 'Unknown',
                likes: data.likes || 0, comments: data.comments || 0, views: data.views || 0,
                duration: data.duration || 0, size: data.size || 0,
                musicTitle: data.music || 'Unknown', musicUrl: data.music_url || null,
                coverUrl: data.cover || null,
                videoUrlHD: data.video_hd || null, videoUrl: data.video || null,
                videoUrlWM: data.video_wm || null, images: [],
            };
        },
    },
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
            // ─── 1. Fetch metadata (fallback chain) ───
            const { result: data, provider: metaProvider } = await fallbackRunner(
                META_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(url) })),
                { stopOnFirstSuccess: true, delayBetweenMs: 500 }
            );

            // ─── 2. Build caption ───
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
┃  🔧 *Meta:* ${metaProvider}
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯

_⚡ Maximum quality • No watermark • ©CybernovA_`;

            // ─── 3. Send cover + caption ───
            let coverSent = false;
            if (data.coverUrl) {
                try {
                    const coverBuf = await downloadBuffer(data.coverUrl, { timeout: 15000, maxRetries: 1 });
                    await sock.sendMessage(from, { image: coverBuf, caption, contextInfo: STYLE }, { quoted: msg });
                    coverSent = true;
                } catch (err) { console.warn('⚠️ cover failed:', err.message); }
            }
            if (!coverSent) {
                await sock.sendMessage(from, { text: caption, contextInfo: STYLE }, { quoted: msg });
            }

            await delay(1200);

            // ─── 4. PHOTO CAROUSEL ───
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
                    } catch (err) { console.warn(`⚠️ photo ${i + 1} failed:`, err.message); }
                }
            }

            // ─── 5. VIDEO (download → send, avec fallback multi-source) ───
            else {
                const videoCandidates = [
                    { url: data.videoUrlHD, label: 'HD' },
                    { url: data.videoUrl, label: 'No-Watermark' },
                    { url: data.videoUrlWM, label: 'Watermark' },
                ].filter(c => c.url);

                let videoBuffer = null, videoLabel = 'none';

                for (const candidate of videoCandidates) {
                    try {
                        console.log(`📥 Trying ${candidate.label} video...`);
                        videoBuffer = await downloadBuffer(candidate.url, { timeout: 120000, maxRetries: 2 });
                        videoLabel = candidate.label;
                        console.log(`✅ ${candidate.label} OK (${formatSize(videoBuffer.length)})`);
                        break;
                    } catch (err) { console.warn(`⚠️ ${candidate.label} failed:`, err.message); }
                }

                if (videoBuffer) {
                    const videoCaption = `🎬 *TikTok Video (${videoLabel})*\n\n👤 @${data.author}\n🎵 ${(data.musicTitle || '').substring(0, 50)}\n⏱️ ${formatDuration(data.duration)}\n📦 ${formatSize(videoBuffer.length)}\n\n_⚡ Zenitsu TikTok_`;

                    try {
                        await sock.sendMessage(from, {
                            video: videoBuffer,
                            mimetype: 'video/mp4',
                            caption: videoCaption,
                            contextInfo: STYLE,
                        }, { quoted: msg });
                        console.log('✅ Video sent');
                    } catch (sendErr) {
                        console.warn('⚠️ video send failed, trying document:', sendErr.message);
                        try {
                            await sock.sendMessage(from, {
                                document: videoBuffer,
                                mimetype: 'video/mp4',
                                fileName: `tiktok_${videoLabel}_${Date.now()}.mp4`,
                                caption: videoCaption,
                            }, { quoted: msg });
                            console.log('✅ Video sent as document');
                        } catch (docErr) { console.error('❌ doc fallback failed:', docErr.message); }
                    }
                    await delay(1200);
                } else {
                    await sock.sendMessage(from, {
                        text: '⚠️ *Video download failed*\n\nAll sources failed. Music will still be attempted.',
                        contextInfo: STYLE,
                    }, { quoted: msg });
                }
            }

            // ─── 6. MUSIC / AUDIO ───
            if (data.musicUrl) {
                try {
                    console.log('🎵 Downloading music...');
                    const musicBuf = await downloadBuffer(data.musicUrl, { timeout: 60000, maxRetries: 2 });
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
                } catch (err) { console.warn('⚠️ music not sent:', err.message); }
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