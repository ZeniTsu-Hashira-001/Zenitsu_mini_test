//commands/pinvid.js
const axios = require('axios');
const { spawn } = require('child_process');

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

const MAX_VIDEO_MB = 50;
const MAX_VIDEO_BYTES = MAX_VIDEO_MB * 1024 * 1024;

const SEARCH_APIS = [
    {
        name: 'NexRay',
        url: (q) =>
            `https://api.nexray.eu.cc/search/pinterestvideo?q=${encodeURIComponent(q)}`,
        timeout: 25000,
    },
    // Ajoute ici d'autres endpoints de secours si besoin
];

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

function cleanTitle(t, fb = 'video') {
    if (!t || typeof t !== 'string') return fb;
    const c = t
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/#\S+/g, '')          // retire les hashtags (lisibilité)
        .replace(/\s+/g, ' ')
        .trim()
        .substring(0, 80);
    return c || fb;
}

function formatDuration(ms) {
    if (!ms || typeof ms !== 'number' || ms <= 0) return '';
    const totalSec = Math.round(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function extractVideoResults(data) {
    let results = [];
    if (data?.result && Array.isArray(data.result)) results = data.result;
    else if (data?.results && Array.isArray(data.results)) results = data.results;
    else if (data?.data && Array.isArray(data.data)) results = data.data;
    else if (Array.isArray(data)) results = data;

    return results
        .map((item) => ({
            title: item.title || item.description || 'Untitled',
            videoUrl: item.video_url || item.video || item.url_mp4 || '',
            thumbnail: item.thumbnail || item.image || '',
            duration: item.duration || 0,
            source: item.url || '',
        }))
        .filter((v) => v.videoUrl && v.videoUrl.startsWith('http'));
}

/**
 * Convert an HLS .m3u8 stream into an MP4 buffer via ffmpeg pipe.
 * Tries stream copy first (fast), falls back to re-encode (safe).
 */
function hlsToMp4Buffer(hlsUrl, mode = 'copy') {
    return new Promise((resolve, reject) => {
        const codecArgs =
            mode === 'copy'
                ? ['-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k']
                : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26',
                   '-c:a', 'aac', '-b:a', '128k'];

        const args = [
            '-loglevel', 'error',
            // User-Agent pour éviter les 403 CDN
            '-user_agent',
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
            '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            // Autorise http/https/ts + AES-128 pour les HLS chiffrés
            '-protocol_whitelist', 'file,http,https,tcp,tls,crypto',
            '-i', hlsUrl,
            ...codecArgs,
            '-movflags', 'frag_keyframe+empty_moov',
            '-f', 'mp4',
            'pipe:1',
        ];

        let ffmpeg;
        try {
            ffmpeg = spawn('ffmpeg', args);
        } catch (err) {
            return reject(err);
        }

        const chunks = [];
        let total = 0;
        let aborted = false;

        ffmpeg.stdout.on('data', (c) => {
            if (aborted) return;
            total += c.length;
            if (total > MAX_VIDEO_BYTES) {
                aborted = true;
                try { ffmpeg.kill('SIGKILL'); } catch (_) {}
                return reject(new Error(`Video exceeds ${MAX_VIDEO_MB} MB`));
            }
            chunks.push(c);
        });

        ffmpeg.stderr.on('data', () => {});
        ffmpeg.on('error', reject);
        ffmpeg.on('close', (code) => {
            if (aborted) return;
            if (code === 0 && chunks.length) return resolve(Buffer.concat(chunks));
            return reject(new Error(`ffmpeg exited ${code}`));
        });
    });
}

async function downloadVideo(hlsUrl) {
    try {
        return await hlsToMp4Buffer(hlsUrl, 'copy');
    } catch (err) {
        console.warn(`⚠️ copy mode failed (${err.message}), retrying re-encode...`);
        return await hlsToMp4Buffer(hlsUrl, 'reencode');
    }
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'pinvid',
    aliases: ['pinvideo', 'pinvideos', 'pv'],
    category: 'search',

    async execute({ sock, msg, args, jid }) {
        // ─── Parse [count] <query> ───
        let count = 3;
        let queryStart = 0;

        if (args[0] && /^\d+$/.test(args[0])) {
            count = Math.min(Math.max(parseInt(args[0], 10), 1), 10);
            queryStart = 1;
        }

        const query = args.slice(queryStart).join(' ').trim();

        if (!query) {
            return sock.sendMessage(jid, {
                text:
                    '📌 *Pinterest Video Search*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.pinvid [count] <query>\n\n' +
                    '✨ *Examples:*\n' +
                    '.pinvid 3 Montagem Noche\n' +
                    '.pinvid Gojo vs Sukuna\n\n' +
                    '💡 Default: 3 | Max: 10',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '🔍', key: msg.key } }); } catch (_) {}

        // ═══════════════════
        // SEARCH
        // ═══════════════════
        let videos = [];
        let usedSource = '';

        for (const api of SEARCH_APIS) {
            try {
                console.log(`🔍 pinvid: searching on ${api.name}...`);
                const { data } = await axios.get(api.url(query), { timeout: api.timeout });
                const results = extractVideoResults(data);

                if (results.length > 0) {
                    videos = results;
                    usedSource = api.name;
                    console.log(`✅ ${api.name}: ${results.length} videos`);
                    break;
                }
            } catch (err) {
                console.warn(`⚠️ ${api.name}: ${err.message}`);
            }
        }

        if (videos.length === 0) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: '❌ No videos found for this query.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Dedupe + pick ───
        const seen = new Set();
        const unique = videos.filter((v) => !seen.has(v.videoUrl) && seen.add(v.videoUrl));
        const selected = unique.slice(0, count);

        // ═══════════════════
        // HEADER
        // ═══════════════════
        await sock.sendMessage(jid, {
            text:
                '📌 *Pinterest Videos*\n\n' +
                `🔍 *Query:* ${query}\n` +
                `🔧 *Source:* ${usedSource}\n` +
                `📊 *Found:* ${selected.length} video(s)\n` +
                '⏳ _Downloading..._',
            contextInfo: STYLE,
        }, { quoted: msg });

        // ═══════════════════
        // DOWNLOAD + SEND
        // ═══════════════════
        let sent = 0;

        for (let i = 0; i < selected.length; i++) {
            const v = selected[i];

            // petit délai entre vidéos
            await new Promise((r) => setTimeout(r, 1200));

            try {
                console.log(
                    `⬇️ [${i + 1}/${selected.length}] ${v.videoUrl.slice(0, 80)}...`
                );

                const buffer = await downloadVideo(v.videoUrl);
                if (!buffer || buffer.length < 1024) {
                    console.log(`⚠️ [${i + 1}] buffer too small`);
                    continue;
                }

                const sizeMB = (buffer.length / (1024 * 1024)).toFixed(2);
                const dur = formatDuration(v.duration);
                const title = cleanTitle(v.title);

                const caption =
                    `📌 *${i + 1}/${selected.length}* — ${title}\n` +
                    (dur ? `⏱ ${dur}\n` : '') +
                    `📦 ${sizeMB} MB\n\n` +
                    '⚡ _Zenitsu_';

                // Envoi vidéo (fallback: document si refus)
                try {
                    await sock.sendMessage(jid, {
                        video: buffer,
                        mimetype: 'video/mp4',
                        caption,
                    }, { quoted: i === 0 ? msg : undefined });
                } catch (vidErr) {
                    console.warn(`⚠️ video send failed, doc fallback: ${vidErr.message}`);
                    await sock.sendMessage(jid, {
                        document: buffer,
                        mimetype: 'video/mp4',
                        fileName: `${title}.mp4`,
                        caption,
                    }, { quoted: i === 0 ? msg : undefined });
                }

                sent++;
                console.log(`✅ [${i + 1}/${selected.length}] ${sizeMB} MB sent`);

            } catch (err) {
                console.warn(`❌ [${i + 1}] ${err.message}`);
            }
        }

        // ═══════════════════
        // FINAL
        // ═══════════════════
        try {
            await sock.sendMessage(jid, {
                react: { text: sent > 0 ? '✅' : '❌', key: msg.key },
            });
        } catch (_) {}

        if (sent === 0) {
            await sock.sendMessage(jid, {
                text:
                    '❌ *Could not download any video*\n\n' +
                    'The source may be blocking access or the media is too large.\n' +
                    '⚡ Try a different query or smaller count.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};