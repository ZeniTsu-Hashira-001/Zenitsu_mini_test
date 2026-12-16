//commands/tiktok.js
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
// USER-AGENT
// ═══════════════════════════════════════

const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function formatNumber(num) {
    if (!num) return '0';
    if (typeof num === 'string') num = parseInt(num, 10) || 0;
    if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + 'M';
    if (num >= 1_000) return (num / 1_000).toFixed(1) + 'K';
    return num.toString();
}

function formatDuration(seconds) {
    if (!seconds) return '0s';
    const s = parseInt(seconds, 10);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m > 0 ? `${m}m ${r}s` : `${r}s`;
}

function formatSize(bytes) {
    if (!bytes) return 'N/A';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function cleanFilename(s, fb = 'tiktok_music') {
    if (!s || typeof s !== 'string') return fb;
    return (
        s
            .replace(/[^a-zA-Z0-9_\-\s]/g, '')
            .replace(/\s+/g, '_')
            .substring(0, 60) || fb
    );
}

function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

// ═══════════════════════════════════════
// ROBUST DOWNLOAD
// ═══════════════════════════════════════

async function downloadBuffer(url, opts = {}) {
    const {
        timeout = 60000,
        maxRetries = 2,
        referer = 'https://www.tiktok.com/',
    } = opts;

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
                    Accept: '*/*',
                    'Accept-Language': 'en-US,en;q=0.9',
                    Referer: referer,
                },
            });

            const buffer = Buffer.from(res.data);
            if (!buffer || buffer.length < 1024) {
                throw new Error('File too small or empty');
            }
            return buffer;
        } catch (err) {
            lastErr = err;
            console.warn(`⚠️ download attempt ${attempt}/${maxRetries} failed: ${err.message}`);
            if (attempt < maxRetries) await delay(1000);
        }
    }

    throw lastErr || new Error('Download failed');
}

// ═══════════════════════════════════════
// TIKWM API
// ═══════════════════════════════════════

async function fetchTikWM(url) {
    const res = await axios.post(
        'https://www.tikwm.com/api/',
        new URLSearchParams({
            url,
            count: '10',
            cursor: '0',
            web: '1',
            hd: '1',
        }).toString(),
        {
            timeout: 30000,
            headers: {
                'User-Agent': UA,
                'Content-Type': 'application/x-www-form-urlencoded',
                Accept: 'application/json',
            },
        }
    );

    const d = res.data?.data;
    if (!d) throw new Error('TikWM: no data returned');

    const isImage = Array.isArray(d.images) && d.images.length > 0;

    return {
        type: isImage ? 'images' : 'video',
        title: d.title || 'No title',
        author: d.author?.unique_id || 'Unknown',
        authorName: d.author?.nickname || 'Unknown',
        authorAvatar: d.author?.avatar || null,

        // Stats
        likes: d.digg_count || 0,
        comments: d.comment_count || 0,
        shares: d.share_count || 0,
        downloads: d.download_count || 0,
        collects: d.collect_count || 0,
        views: d.play_count || 0,

        duration: d.duration || 0,
        size: d.size || 0,

        // Music
        musicTitle: d.music_info?.title || 'Unknown music',
        musicAuthor: d.music_info?.author || '',
        musicUrl: d.music || d.music_info?.play || null,

        // Cover
        coverUrl: d.cover || d.origin_cover || null,

        // Video candidates
        videoUrlHD: d.hdplay || null,
        videoUrl: d.play || null,
        videoUrlWM: d.wmplay || null,

        // Photo carousel
        images: d.images || [],
    };
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'tiktok',
    aliases: ['tt', 'tik', 'tiktokdl'],
    category: 'downloader',
    description: 'Download TikTok videos without watermark',

    async execute({ sock, msg, args, jid }) {
        const from = jid || msg?.key?.remoteJid;
        const url = args[0];

        if (!from) return;

        if (!url || !/tiktok\.com/i.test(url)) {
            if (msg?.key) await sock.sendMessage(from, { react: { text: '❓', key: msg.key } }).catch(() => {});
            return sock.sendMessage(from, {
                text:
                    '❌ *Usage:*\n`.tiktok [TikTok link]`\n\n' +
                    '*Examples:*\n' +
                    '`.tiktok https://vm.tiktok.com/xxxxx`\n' +
                    '`.tiktok https://www.tiktok.com/@user/video/123456`',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (msg?.key) await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }).catch(() => {});

        try {
            // ─── 1. Fetch metadata ───
            const data = await fetchTikWM(url);
            if (!data.videoUrl && data.images.length === 0) {
                throw new Error('No downloadable media found');
            }

            // ─── 2. Build caption ───
            const caption = `╭━━━━❲ *TIKTOK DOWNLOAD* ❳━━━━╮
┃
┃  🎵 *Title:*
┃  ${(data.title || 'No title').substring(0, 100)}
┃
┃  👤 *Author:*
┃  @${data.author} (${data.authorName})
┃
┃  📊 *Statistics:*
┃  • ❤️ Likes: ${formatNumber(data.likes)}
┃  • 💬 Comments: ${formatNumber(data.comments)}
┃  • 👁️ Views: ${formatNumber(data.views)}
┃  • 🔄 Shares: ${formatNumber(data.shares)}
┃  • 📥 Downloads: ${formatNumber(data.downloads)}
┃  • 🔖 Saves: ${formatNumber(data.collects)}
┃
┃  ⏱️ *Duration:* ${formatDuration(data.duration)}
┃  🎶 *Music:* ${(data.musicTitle || 'Unknown').substring(0, 50)}
┃  🎤 *Artist:* ${data.musicAuthor || 'Unknown'}
┃
┃  📁 *Type:* ${data.type === 'images' ? `Photos (${data.images.length})` : 'Video'}
┃  📦 *Size:* ${formatSize(data.size)}
┃
╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯

_⚡ Maximum quality • No watermark • ©CybernovA_`;

            // ─── 3. Send cover + full info ───
            let coverSent = false;
            if (data.coverUrl) {
                try {
                    const coverBuffer = await downloadBuffer(data.coverUrl, {
                        timeout: 15000,
                        maxRetries: 1,
                    });
                    await sock.sendMessage(from, {
                        image: coverBuffer,
                        caption,
                        contextInfo: STYLE,
                    }, { quoted: msg });
                    coverSent = true;
                } catch (err) {
                    console.warn('⚠️ cover download failed:', err.message);
                }
            }
            if (!coverSent) {
                await sock.sendMessage(from, {
                    text: caption,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            await delay(1200);

            // ─── 4. PHOTO CAROUSEL ───
            if (data.type === 'images') {
                const maxImages = Math.min(data.images.length, 10);
                let sent = 0;

                for (let i = 0; i < maxImages; i++) {
                    try {
                        const imgBuf = await downloadBuffer(data.images[i], {
                            timeout: 20000,
                            maxRetries: 2,
                        });
                        await sock.sendMessage(from, {
                            image: imgBuf,
                            caption: `📸 *Photo ${i + 1}/${maxImages}*`,
                            contextInfo: STYLE,
                        }, { quoted: i === 0 ? msg : undefined });
                        sent++;
                        await delay(800);
                    } catch (err) {
                        console.warn(`⚠️ photo ${i + 1} failed:`, err.message);
                    }
                }
                console.log(`✅ Sent ${sent}/${maxImages} photos`);
            }

            // ─── 5. VIDEO (download → send, with multi-source fallback) ───
            else {
                const candidates = [
                    { url: data.videoUrlHD, label: 'HD' },
                    { url: data.videoUrl, label: 'No-Watermark' },
                    { url: data.videoUrlWM, label: 'Watermark' },
                ].filter((c) => c.url);

                let videoBuffer = null;
                let videoLabel = 'none';

                for (const candidate of candidates) {
                    try {
                        console.log(`📥 Trying ${candidate.label} video...`);
                        videoBuffer = await downloadBuffer(candidate.url, {
                            timeout: 120000,
                            maxRetries: 2,
                        });
                        videoLabel = candidate.label;
                        console.log(
                            `✅ ${candidate.label} video downloaded (${formatSize(videoBuffer.length)})`
                        );
                        break;
                    } catch (err) {
                        console.warn(`⚠️ ${candidate.label} failed: ${err.message}`);
                    }
                }

                if (videoBuffer) {
                    const videoCaption =
                        `🎬 *TikTok Video (${videoLabel})*\n\n` +
                        `👤 @${data.author}\n` +
                        `🎵 ${(data.musicTitle || '').substring(0, 50)}\n` +
                        `⏱️ ${formatDuration(data.duration)}\n` +
                        `📦 ${formatSize(videoBuffer.length)}\n\n` +
                        '_⚡ Zenitsu TikTok_';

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
                                fileName: `tiktok_${videoLabel.toLowerCase()}_${Date.now()}.mp4`,
                                caption: videoCaption,
                            }, { quoted: msg });
                            console.log('✅ Video sent as document');
                        } catch (docErr) {
                            console.error('❌ video doc fallback failed:', docErr.message);
                        }
                    }
                    await delay(1200);
                } else {
                    console.error('❌ All video sources failed');
                    await sock.sendMessage(from, {
                        text:
                            '⚠️ *Video download failed*\n\n' +
                            'All sources (HD, no-watermark, watermark) returned an error.\n' +
                            '⚡ Music will still be attempted.',
                        contextInfo: STYLE,
                    }, { quoted: msg });
                }
            }

            // ─── 6. MUSIC / AUDIO ───
            if (data.musicUrl) {
                try {
                    console.log('🎵 Downloading music...');
                    const musicBuffer = await downloadBuffer(data.musicUrl, {
                        timeout: 60000,
                        maxRetries: 2,
                    });

                    const baseName = cleanFilename(data.musicTitle, 'tiktok_music');

                    await sock.sendMessage(from, {
                        audio: musicBuffer,
                        mimetype: 'audio/mpeg',
                        ptt: false,
                        fileName: `${baseName}.mp3`,
                    }, { quoted: msg });

                    // Info card for the music (audio messages don't show captions reliably)
                    await sock.sendMessage(from, {
                        text:
                            '🎵 *TikTok Music*\n\n' +
                            `🎶 *Title:* ${data.musicTitle}\n` +
                            `👤 *Artist:* ${data.musicAuthor || 'Unknown'}\n` +
                            `📦 *Size:* ${formatSize(musicBuffer.length)}\n\n` +
                            '_⚡ Zenitsu TikTok_',
                        contextInfo: STYLE,
                    }, { quoted: msg });

                    console.log('✅ Music sent');
                } catch (err) {
                    console.warn('⚠️ music not sent:', err.message);
                }
            }

            // ─── 7. Final reaction ───
            if (msg?.key) {
                await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }).catch(() => {});
            }

        } catch (err) {
            console.error('❌ TikTok error:', err.message);
            if (msg?.key) {
                await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }).catch(() => {});
            }

            await sock.sendMessage(from, {
                text:
                    '❌ *TikTok Download Failed*\n\n' +
                    `${err.message}\n\n` +
                    '_⚡ Try again with another link._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};