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
// HEADERS COMPLETS (le fix principal)
// ═══════════════════════════════════════
function apiHeaders(extra = {}) {
    return {
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
            '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-US,en;q=0.9',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': 'https://api.nexray.eu.cc/',
        'Origin': 'https://api.nexray.eu.cc',
        ...extra,
    };
}

function downloadHeaders(referer = 'https://www.youtube.com/') {
    return {
        'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
            '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': referer,
        'Origin': 'https://www.youtube.com',
        'Range': 'bytes=0-',
    };
}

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
// SEARCH PROVIDERS (inchangé, juste un aperçu)
// ═══════════════════════════════════════
const SEARCH_PROVIDERS = [ /* ... (tes providers de recherche existants) ... */ ];

// ═══════════════════════════════════════
// DOWNLOAD PROVIDERS (avec headers + fallback)
// ═══════════════════════════════════════
const DOWNLOAD_PROVIDERS = [
    {
        name: 'NexRay YTMP3 (headers complets)',
        fn: async (url) => {
            const res = await axios.get(
                `https://api.nexray.eu.cc/downloader/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 45000, headers: apiHeaders() }
            );
            const r = res.data?.result;
            if (!r?.url) throw new Error('NexRay: pas d\'URL dans la réponse');
            return {
                downloadUrl: r.url,
                title: r.title || '',
                artist: r.channel || '',
                thumbnail: r.thumbnail || '',
                duration: r.duration || 0,
            };
        },
    },
    {
        name: 'Sylphy V1',
        fn: async (url) => {
            const res = await axios.get(
                `https://sylphyy.xyz/download/ytmp3?url=${encodeURIComponent(url)}&api_key=sylph-ebe16eb2`,
                { timeout: 45000, headers: apiHeaders({ Referer: 'https://sylphyy.xyz/' }) }
            );
            const r = res.data?.result;
            if (!r?.dl_url) throw new Error('Sylphy: pas de dl_url');
            return {
                downloadUrl: r.dl_url,
                title: r.title || '',
                artist: r.author || '',
                thumbnail: r.thumb || '',
            };
        },
    },
    {
        name: 'DavidCyril YTMP3',
        fn: async (url) => {
            const res = await axios.get(
                `https://apis.davidcyriltech.my.id/download/ytmp3?url=${encodeURIComponent(url)}`,
                { timeout: 45000, headers: apiHeaders({ Referer: 'https://apis.davidcyriltech.my.id/' }) }
            );
            const r = res.data?.result;
            if (!r?.download_url) throw new Error('DavidCyril: pas de download_url');
            return {
                downloadUrl: r.download_url,
                title: r.title || '',
                artist: r.author || '',
                thumbnail: r.thumbnail || '',
            };
        },
    },
    {
        name: 'NeoSoft',
        fn: async (url) => {
            const res = await axios.get(
                `https://api.neosoft.best/api/downloader/youtube-play?q=${encodeURIComponent(url)}&type=mp3`,
                { timeout: 45000, headers: apiHeaders({ Referer: 'https://api.neosoft.best/' }) }
            );
            if (!res.data?.download) throw new Error('NeoSoft: pas de download');
            return {
                downloadUrl: res.data.download,
                title: res.data.title || '',
                artist: res.data.artist || '',
                thumbnail: res.data.thumbnail || '',
                duration: res.data.duration || 0,
            };
        },
    },
];

// ═══════════════════════════════════════
// DOWNLOAD BUFFER ROBUSTE
// ═══════════════════════════════════════
async function downloadAudioBuffer(url, referer = 'https://www.youtube.com/') {
    // Méthode 1 : direct avec headers complets
    try {
        const res = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout: 120000,
            maxRedirects: 5,
            maxContentLength: 50 * 1024 * 1024,
            headers: downloadHeaders(referer),
        });
        const buf = Buffer.from(res.data);
        if (buf.length > 1024) {
            console.log('✅ Téléchargement direct réussi');
            return buf;
        }
        throw new Error('Buffer trop petit');
    } catch (err) {
        console.warn(`⚠️ Téléchargement direct échoué: ${err.message}`);
    }

    // Méthode 2 : via corsproxy.io
    try {
        const proxyUrl = `https://corsproxy.io/?${encodeURIComponent(url)}`;
        const res = await axios.get(proxyUrl, {
            responseType: 'arraybuffer',
            timeout: 120000,
            maxContentLength: 50 * 1024 * 1024,
        });
        const buf = Buffer.from(res.data);
        if (buf.length > 1024) {
            console.log('✅ Téléchargement via corsproxy réussi');
            return buf;
        }
        throw new Error('Buffer trop petit via proxy');
    } catch (err) {
        console.warn(`⚠️ corsproxy échoué: ${err.message}`);
    }

    throw new Error('Toutes les méthodes de téléchargement ont échoué');
}

// ═══════════════════════════════════════
// ID3 TAGGING
// ═══════════════════════════════════════
async function tagMp3(buf, meta) {
    if (!NodeID3) return buf;
    try {
        const tags = {
            title: truncate(meta.title, 100),
            artist: truncate(meta.artist, 100),
            album: 'Zenitsu Music',
        };
        if (meta.coverUrl) {
            try {
                const cover = await axios.get(meta.coverUrl, {
                    responseType: 'arraybuffer',
                    timeout: 15000,
                    headers: { 'User-Agent': 'Mozilla/5.0' },
                });
                const coverBuf = Buffer.from(cover.data);
                if (coverBuf.length > 0 && coverBuf.length < 1048576) {
                    tags.image = {
                        mime: 'image/jpeg',
                        type: { id: 3, name: 'front cover' },
                        description: 'Cover',
                        imageBuffer: coverBuf,
                    };
                }
            } catch (_) {}
        }
        return NodeID3.write(tags, buf);
    } catch (err) {
        console.warn('⚠️ ID3 échoué:', err.message);
        return buf;
    }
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
                text:
                    '🎵 *YouTube Music Downloader*\n\n' +
                    '⚡ *Usage:*\n' +
                    '• `.play <song>` — Recherche\n' +
                    '• `.play <number>` — Téléchargement\n\n' +
                    '✨ *Exemples:*\n' +
                    '• `.play Spectre Alan Walker`\n' +
                    '• `.play 1`',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ─── Téléchargement par numéro ───
        const numMatch = input.match(/^(\d+)$/);
        if (numMatch) {
            const idx = parseInt(numMatch[1], 10) - 1;
            const stored = activeSearches.get(sender);
            if (!stored?.results?.length) {
                return sock.sendMessage(jid, {
                    text: '⚠️ Aucune recherche active. Utilise `.play <chanson>` d\'abord.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
            if (Date.now() - stored.timestamp > SEARCH_TTL) {
                activeSearches.delete(sender);
                return sock.sendMessage(jid, {
                    text: '⚠️ Recherche expirée. Relance la recherche.',
                    contextInfo: STYLE,
                }, { quoted: msg });
            }
            if (idx < 0 || idx >= stored.results.length) {
                return sock.sendMessage(jid, {
                    text: `⚠️ Numéro invalide. Choisis entre 1 et ${stored.results.length}.`,
                    contextInfo: STYLE,
                }, { quoted: msg });
            }

            const track = stored.results[idx];
            return await downloadMusic(sock, msg, jid, track);
        }

        // ─── Recherche ───
        try { await sock.sendMessage(jid, { react: { text: '🔍', key: msg.key } }); } catch (_) {}

        let results, searchSource;
        try {
            const { result, provider } = await fallbackRunner(
                SEARCH_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(input) })),
                { stopOnFirstSuccess: true, delayBetweenMs: 400 }
            );
            results = result;
            searchSource = provider;
        } catch (err) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: '❌ Aucun résultat trouvé. Essaie d\'autres mots-clés.',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        const filtered = results.filter(r => !r.durationSeconds || r.durationSeconds <= MAX_DURATION_SEC);
        const final = (filtered.length >= 3 ? filtered : results).slice(0, 5);
        activeSearches.set(sender, { results: final, timestamp: Date.now() });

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
        } catch {
            await sock.sendMessage(jid, { text: caption, contextInfo: STYLE }, { quoted: msg });
        }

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
        text:
            `⏳ *Préparation...*\n\n` +
            `🎵 *Titre:* ${truncate(track.title, 80)}\n` +
            `⏱ *Durée:* ${formatDuration(track.durationSeconds)}\n\n` +
            `_Veuillez patienter..._`,
        contextInfo: STYLE,
    }, { quoted: msg });

    try { await sock.sendMessage(jid, { react: { text: '⬇️', key: msg.key } }); } catch (_) {}

    // ─── 1. Obtenir l'URL de téléchargement (fallback chain) ───
    let dlResult, usedApi;
    try {
        const { result, provider } = await fallbackRunner(
            DOWNLOAD_PROVIDERS.map(p => ({ name: p.name, fn: () => p.fn(track.url) })),
            { stopOnFirstSuccess: true, delayBetweenMs: 600 }
        );
        dlResult = result;
        usedApi = provider;
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, {
            text: `❌ *Tous les fournisseurs de téléchargement ont échoué.*\n\n💡 Essaie une autre chanson ou une vidéo plus courte.`,
            contextInfo: STYLE,
        }, { quoted: msg });
    }

    // ─── 2. Télécharger le buffer audio ───
    let audioBuf;
    try {
        console.log(`📥 Téléchargement audio depuis ${dlResult.downloadUrl.substring(0, 80)}...`);
        audioBuf = await downloadAudioBuffer(dlResult.downloadUrl);
        const sizeMB = audioBuf.length / 1048576;
        if (sizeMB > MAX_FILE_MB) {
            throw new Error(`Fichier trop volumineux (${sizeMB.toFixed(1)} Mo > ${MAX_FILE_MB} Mo)`);
        }
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, {
            text: `❌ *Échec du téléchargement audio.*\n\n⚠️ ${err.message}`,
            contextInfo: STYLE,
        }, { quoted: msg });
    }

    const title = dlResult.title || track.title || 'Inconnu';
    const artist = dlResult.artist || track.channel || 'YouTube Music';
    const thumbnail = dlResult.thumbnail || track.thumbnail || FALLBACK_THUMB;
    const duration = track.durationSeconds || dlResult.duration || 0;

    // ─── 3. ID3 + envoi ───
    const tagged = await tagMp3(audioBuf, { title, artist, coverUrl: thumbnail });

    try {
        await sock.sendMessage(jid, {
            audio: tagged,
            mimetype: 'audio/mpeg',
            ptt: false,
            fileName: `${truncate(title, 60)}.mp3`,
            contextInfo: {
                externalAdReply: {
                    title: truncate(title, 100),
                    body: truncate(artist, 100),
                    thumbnailUrl: thumbnail,
                    sourceUrl: track.url || '',
                    mediaType: 1,
                    renderLargerThumbnail: true,
                },
            },
        }, { quoted: msg });

        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, {
            text:
                `🎵 *${truncate(title, 80)}*\n` +
                `🎤 ${truncate(artist, 60)}\n` +
                `⏱ ${formatDuration(duration)} • 📦 ${(audioBuf.length / 1048576).toFixed(2)} Mo\n` +
                `🔧 ${usedApi}`,
            contextInfo: STYLE,
        }, { quoted: msg });

        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
    } catch (err) {
        await sock.sendMessage(jid, { delete: progress.key }).catch(() => {});
        await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }).catch(() => {});
        return sock.sendMessage(jid, {
            text: `❌ *Échec de l'envoi audio.*\n\n⚠️ ${err.message}`,
            contextInfo: STYLE,
        }, { quoted: msg });
    }
}