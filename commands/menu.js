//commands/menu.js
const fs = require('fs');
const path = require('path');
const axios = require('axios');

// ═══════════════════════════════════════
// CONFIG
// ═══════════════════════════════════════

const BOT_INFO = {
    name: '𝐙𝐞𝐧𝐢𝐭𝐬𝐮 𝐌𝐢𝐧𝐢',
    owner: '50935729494',
    channelName: '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟',
    channelJid: '120363425394543602@newsletter',
    description: 'ᴄʏʙᴇʀɴᴏᴠᴀ 𝐗 𝙈𝙀𝙏Α',
    version: '4.2.0',
};

// ═══════════════════════════════════════
// MEDIA DATABASES (3 separate files)
// ═══════════════════════════════════════

const IMG_DB  = path.join(process.cwd(), 'database', 'menuimg.json');
const SONG_DB = path.join(process.cwd(), 'database', 'menusong.json');
const VID_DB  = path.join(process.cwd(), 'database', 'menuvid.json');

// ═══════════════════════════════════════
// LIMITS
// ═══════════════════════════════════════

const MAX_MEDIA_SIZE_MB = 10;
const MAX_MEDIA_SIZE_BYTES = MAX_MEDIA_SIZE_MB * 1024 * 1024;
const SIZE_CHECK_TIMEOUT = 6000;
const SIZE_CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Cache for HEAD request results
const sizeCache = new Map();

// ═══════════════════════════════════════
// DATABASE HELPERS
// ═══════════════════════════════════════

function ensureDbFiles() {
    const dir = path.dirname(IMG_DB);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    for (const p of [IMG_DB, SONG_DB, VID_DB]) {
        if (!fs.existsSync(p)) fs.writeFileSync(p, JSON.stringify([], null, 2));
    }
}

function loadList(filePath) {
    ensureDbFiles();
    try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return Array.isArray(data) ? data : [];
    } catch (_) {
        return [];
    }
}

function saveList(filePath, arr) {
    ensureDbFiles();
    fs.writeFileSync(filePath, JSON.stringify(arr, null, 2));
}

function getImages()  { return loadList(IMG_DB); }
function getSongs()   { return loadList(SONG_DB); }
function getVideos()  { return loadList(VID_DB); }

// ═══════════════════════════════════════
// SIZE CHECK (HEAD → Range fallback)
// ═══════════════════════════════════════

async function checkFileSize(url) {
    // Cache check
    const cached = sizeCache.get(url);
    if (cached && Date.now() - cached.timestamp < SIZE_CACHE_TTL) {
        return cached;
    }

    let result = { valid: true, size: 0, timestamp: Date.now() };

    // ─── HEAD request ───
    try {
        const res = await axios.head(url, {
            timeout: SIZE_CHECK_TIMEOUT,
            maxRedirects: 5,
            headers: { 'User-Agent': UA },
            validateStatus: (s) => s < 400,
        });
        const len = parseInt(res.headers['content-length'], 10);
        if (!isNaN(len)) {
            result = {
                valid: len <= MAX_MEDIA_SIZE_BYTES,
                size: len,
                timestamp: Date.now(),
            };
        }
    } catch (_) {
        // ─── Fallback: GET with Range (some servers block HEAD) ───
        try {
            const res = await axios.get(url, {
                timeout: SIZE_CHECK_TIMEOUT,
                maxRedirects: 5,
                headers: { 'User-Agent': UA, 'Range': 'bytes=0-0' },
                validateStatus: (s) => s < 400,
            });
            const cr = res.headers['content-range'];
            if (cr) {
                const m = cr.match(/\/(\d+)$/);
                if (m) {
                    const len = parseInt(m[1], 10);
                    result = {
                        valid: len <= MAX_MEDIA_SIZE_BYTES,
                        size: len,
                        timestamp: Date.now(),
                    };
                }
            }
        } catch (_) {
            // Can't determine size → allow (safety fallback)
        }
    }

    sizeCache.set(url, result);
    return result;
}

async function filterBySize(urls) {
    if (!urls?.length) return [];
    const checks = await Promise.all(urls.map(async (url) => {
        const check = await checkFileSize(url);
        return { url, valid: check.valid, size: check.size };
    }));
    return checks.filter(c => c.valid);
}

// ═══════════════════════════════════════
// PROFILE PICTURE FALLBACK
// ═══════════════════════════════════════

async function getProfilePicBuffer(sock, jid) {
    // Normalize JID
    let target = jid;
    if (!target.includes('@')) target = `${target}@s.whatsapp.net`;
    else if (target.includes(':')) target = `${target.split(':')[0]}@s.whatsapp.net`;

    // ─── Standard method ───
    try {
        const url = await sock.profilePictureUrl(target, 'image');
        if (url && typeof url === 'string' && url.startsWith('http')) {
            const res = await axios.get(url, {
                responseType: 'arraybuffer',
                timeout: 15000,
                maxContentLength: MAX_MEDIA_SIZE_BYTES,
                headers: { 'User-Agent': UA },
            });
            return Buffer.from(res.data);
        }
    } catch (_) {}

    // ─── IQ fallback ───
    if (typeof sock.query === 'function') {
        try {
            const result = await sock.query({
                tag: 'iq',
                attrs: {
                    target,
                    to: 's.whatsapp.net',
                    type: 'get',
                    xmlns: 'w:profile:picture',
                },
                content: [{ tag: 'picture', attrs: { type: 'image', query: 'url' } }],
            });
            const content = result?.content || [];
            const node = Array.isArray(content)
                ? content.find(n => n?.tag === 'picture')
                : null;
            const url = node?.attrs?.url;
            if (url && url.startsWith('http')) {
                const res = await axios.get(url, {
                    responseType: 'arraybuffer',
                    timeout: 15000,
                    headers: { 'User-Agent': UA },
                });
                return Buffer.from(res.data);
            }
        } catch (_) {}
    }

    return null;
}

// ═══════════════════════════════════════
// MEDIA PICKER
// ═══════════════════════════════════════

async function pickMedia(sock, senderJid) {
    // ─── Load and filter by size ───
    const [imgs, vids] = await Promise.all([
        filterBySize(getImages()),
        filterBySize(getVideos()),
    ]);

    const pool = [
        ...imgs.map(x => ({ type: 'image', url: x.url, size: x.size })),
        ...vids.map(x => ({ type: 'video', url: x.url, size: x.size })),
    ];

    if (pool.length > 0) {
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        return { ...chosen, isFallback: false };
    }

    // ─── No valid media → profile picture ───
    console.log('⚠️ No valid menu media → using profile picture fallback');
    const ppBuf = await getProfilePicBuffer(sock, senderJid);
    if (ppBuf && ppBuf.length > 500) {
        return { type: 'image', buffer: ppBuf, size: ppBuf.length, isFallback: true };
    }

    return null;
}

async function pickSong() {
    const songs = await filterBySize(getSongs());
    if (songs.length === 0) return null;
    return songs[Math.floor(Math.random() * songs.length)].url;
}

// ═══════════════════════════════════════
// UTILS
// ═══════════════════════════════════════

function formatUptime(ms) {
    const s = Math.floor(ms / 1000);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h ${m % 60}m ${s % 60}s`;
}

function getNumber(jid) {
    if (!jid) return '';
    return jid.split('@')[0].split(':')[0];
}

function getGreeting() {
    const h = new Date().getUTCHours();
    if (h >= 5 && h < 12)  return { emoji: '🌅', text: '𝔾𝕠𝕠𝕕 𝕄𝕠𝕣𝕟𝕚𝕟𝕘', icon: '☀️' };
    if (h >= 12 && h < 17) return { emoji: '🌤️', text: '𝔾𝕠𝕠𝕕 𝔸𝕗𝕥𝕖𝕣𝕟𝕠𝕠𝕟', icon: '🌤️' };
    if (h >= 17 && h < 21) return { emoji: '🌅', text: '🄶🄾🄾🄳 🄴🅅🄴🄽🄸🄽🄶', icon: '🌅' };
    return { emoji: '🌙', text: 'Ⓖⓞⓞⓓ Ⓝⓘⓖⓗⓣ', icon: '💤' };
}

function getStyle() {
    return {
        forwardingScore: 350,
        isForwarded: true,
        forwardedNewsletterMessageInfo: {
            newsletterJid: BOT_INFO.channelJid,
            newsletterName: BOT_INFO.channelName,
            serverMessageId: 202,
        },
    };
}

// ═══════════════════════════════════════
// MEDIA MANAGEMENT SUBCOMMANDS
// ═══════════════════════════════════════

const TYPE_MAP = {
    'img': 'img', 'image': 'img',
    'song': 'song', 'audio': 'song', 'music': 'song',
    'vid': 'vid', 'video': 'vid',
};

const DB_PATH_FOR = { img: IMG_DB, song: SONG_DB, vid: VID_DB };

async function handleMediaManagement(sock, msg, args, jid) {
    const sub = (args[0] || '').toLowerCase();
    const rawType = (args[1] || '').toLowerCase();
    const value = args[2];

    // ─── LIST ───
    if (sub === 'list') {
        const t = TYPE_MAP[rawType];
        if (!t) {
            return sock.sendMessage(jid, {
                text:
                    '📋 *List media*\n\n' +
                    '⚡ `.menu list <img|song|vid>`\n\n' +
                    'Examples:\n' +
                    '`.menu list img`\n' +
                    '`.menu list song`\n' +
                    '`.menu list vid`',
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        const items = loadList(DB_PATH_FOR[t]);
        let text = `📋 *${t.toUpperCase()} List*\n\n📊 Total: ${items.length}\n\n`;
        if (items.length === 0) {
            text += `_Database is empty._\n`;
        } else {
            items.forEach((item, i) => {
                const preview = item.length > 80 ? item.substring(0, 77) + '...' : item;
                text += `✦ ${i + 1}. ${preview}\n`;
            });
        }
        text += `\n━━━━━━━━━━━━━━━\n_©CybernovA_`;
        return sock.sendMessage(jid, { text, contextInfo: getStyle() }, { quoted: msg });
    }

    // ─── ADD ───
    if (sub === 'add') {
        const t = TYPE_MAP[rawType];
        if (!t || !value) {
            return sock.sendMessage(jid, {
                text:
                    '➕ *Add media*\n\n' +
                    '⚡ `.menu add <img|song|vid> <url>`\n\n' +
                    'Examples:\n' +
                    '`.menu add img https://...`\n' +
                    '`.menu add song https://...`\n' +
                    '`.menu add vid https://...`\n\n' +
                    `💡 Max size: ${MAX_MEDIA_SIZE_MB} MB`,
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        if (!value.startsWith('http')) {
            return sock.sendMessage(jid, {
                text: '❌ *Invalid URL* — must start with http:// or https://',
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '⏳', key: msg.key } }); } catch (_) {}

        const list = loadList(DB_PATH_FOR[t]);
        if (list.includes(value)) {
            try { await sock.sendMessage(jid, { react: { text: '⚠️', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: '⚠️ *Already exists* — this URL is already in the database.',
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        // Size check
        const check = await checkFileSize(value);
        if (!check.valid) {
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text:
                    `❌ *File too large*\n\n` +
                    `📦 Size: ${(check.size / 1048576).toFixed(2)} MB\n` +
                    `🚫 Limit: ${MAX_MEDIA_SIZE_MB} MB`,
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        list.push(value);
        saveList(DB_PATH_FOR[t], list);
        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        const sizeInfo = check.size > 0 ? `${(check.size / 1048576).toFixed(2)} MB` : 'unknown';
        return sock.sendMessage(jid, {
            text:
                `✅ *${t.toUpperCase()} added*\n\n` +
                `🔗 ${value}\n` +
                `📦 Size: ${sizeInfo}\n` +
                `📊 Total: ${list.length}`,
            contextInfo: getStyle(),
        }, { quoted: msg });
    }

    // ─── REMOVE ───
    if (sub === 'remove' || sub === 'rm') {
        const t = TYPE_MAP[rawType];
        if (!t || !value) {
            return sock.sendMessage(jid, {
                text:
                    '🗑️ *Remove media*\n\n' +
                    '⚡ `.menu remove <img|song|vid> <index|all>`\n\n' +
                    'Examples:\n' +
                    '`.menu remove img 2`\n' +
                    '`.menu remove song all`',
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        const list = loadList(DB_PATH_FOR[t]);
        if (list.length === 0) {
            return sock.sendMessage(jid, {
                text: `⚠️ *No ${t} in database*`,
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        // Remove ALL
        if (value.toLowerCase() === 'all') {
            const count = list.length;
            saveList(DB_PATH_FOR[t], []);
            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            return sock.sendMessage(jid, {
                text: `✅ *All ${t} removed* (${count} items)\n\n💡 _Use profile picture fallback if database is empty._`,
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        // Remove by index
        const idx = parseInt(value, 10) - 1;
        if (isNaN(idx) || idx < 0 || idx >= list.length) {
            return sock.sendMessage(jid, {
                text: `❌ *Invalid index* — use 1 to ${list.length}.`,
                contextInfo: getStyle(),
            }, { quoted: msg });
        }

        const removed = list.splice(idx, 1)[0];
        saveList(DB_PATH_FOR[t], list);
        try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        return sock.sendMessage(jid, {
            text:
                `✅ *${t.toUpperCase()} removed*\n\n` +
                `🗑️ ${removed.substring(0, 80)}\n` +
                `📊 Remaining: ${list.length}`,
            contextInfo: getStyle(),
        }, { quoted: msg });
    }

    return null;
}

// ═══════════════════════════════════════
// MAIN COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'menu',
    aliases: ['help', 'allmenu', 'commands'],

    async execute({ sock, msg, args, jid, config, stats, subBots }) {
        try {
            // ─── Management subcommands ───
            if (args.length > 0 && ['add', 'remove', 'rm', 'list'].includes(args[0]?.toLowerCase())) {
                const handled = await handleMediaManagement(sock, msg, args, jid);
                if (handled) return;
            }

            try { await sock.sendMessage(jid, { react: { text: '⚡', key: msg.key } }); } catch (_) {}

            const senderJid = msg.key.participant || msg.key.remoteJid;

            // ─── Time & greeting ───
            const greeting = getGreeting();
            const now = new Date();
            const dayName = now.toLocaleDateString('en-US', { weekday: 'long' });
            const date = now.getDate();
            const month = now.toLocaleDateString('en-US', { month: 'long' });
            const year = now.getFullYear();
            const time = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
            const gmtHours = now.getUTCHours();
            const gmtMinutes = now.getUTCMinutes();
            const gmtTime = `${String(gmtHours).padStart(2, '0')}:${String(gmtMinutes).padStart(2, '0')} GMT`;

            const uptime = formatUptime(Date.now() - (stats?.startTime || Date.now()));

            // ─── Build command categories ───
            const commandsPath = path.resolve(config?.commandsDir || './commands');
            const categories = {};
            let totalLoaded = 0;

            if (fs.existsSync(commandsPath)) {
                const files = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));
                for (const file of files) {
                    try {
                        const filePath = path.join(commandsPath, file);
                        delete require.cache[require.resolve(filePath)];
                        const cmdModule = require(filePath);
                        const cmds = Array.isArray(cmdModule) ? cmdModule : [cmdModule];

                        for (const cmd of cmds) {
                            if (cmd?.name) {
                                const cat = cmd.category || 'general';
                                if (!categories[cat]) categories[cat] = [];
                                categories[cat].push(cmd.name);
                                totalLoaded++;
                            }
                        }
                    } catch (err) {
                        console.log(`⚠️ Plugin scan failed: ${file}`);
                    }
                }
            }

            // ─── Build menu text ───
            const sortedCats = Object.keys(categories).sort();
            let menuText = '';

            for (const cat of sortedCats) {
                const cmds = categories[cat].sort();
                if (!cmds.length) continue;

                menuText += `\n━ ━ ━ ━ ━ ━ ━ ━ ━ ━ ━\n`;
                menuText += `   ${greeting.icon} *${cat.toUpperCase()}* ${greeting.icon}\n`;
                menuText += `━ ━ ━ ━ ━ ━ ━ ━ ━ ━ ━\n`;
                cmds.forEach(cmd => {
                    menuText += `  ✦ ${cmd}\n`;
                });
            }

            if (!menuText) {
                menuText = `\n━ ━ ━ ━ ━ ━ ━ ━ ━ ━ ━\n   ⚡ *COMMANDS* ⚡\n━ ━ ━ ━ ━ ━ ━ ━ ━ ━ ━\n  ✦ No commands mapped.\n`;
            }

            // ─── Caption with cool symbols ───
            const caption =
                `╭━━〔 🌟 *${BOT_INFO.name}* 🌟 〕━━┈⊷\n` +
                `┃\n` +
                `┃  ╔══════════════════════╗\n` +
                `┃  ║ ${greeting.emoji} *${greeting.text}* ${greeting.icon}\n` +
                `┃  ╚══════════════════════╝\n` +
                `┃\n` +
                `┃  📱 *User*    : @${getNumber(senderJid)}\n` +
                `┃  ⏳ *Uptime*  : ${uptime}\n` +
                `┃  🔰 *Prefix*  : [ ${config?.PREFIX || '.'} ]\n` +
                `┃  🤖 *Subbots* : ${subBots?.size || 0}\n` +
                `┃  📦 *Cmds*    : ${totalLoaded}\n` +
                `┃\n` +
                `┃  ──── ⋆⋅☆⋅⋆ ────\n` +
                `┃\n` +
                `┃  📅 *${dayName}*\n` +
                `┃  📆 *${date} ${month} ${year}*\n` +
                `┃  🕒 *${time}*\n` +
                `┃  🕐 *${gmtTime}*\n` +
                `┃\n` +
                `╰━━━━━━━━━━━━━━━━━━━━┈⊷\n` +
                `${menuText}\n` +
                `━ ━ ━ ━ ━ ━ ━ ━ ━ ━ ━\n` +
                `> ⚡ ${BOT_INFO.description}\n` +
                `> 📌 v${BOT_INFO.version}\n` +
                `> 🌐 _Powered by Zenitsu Mini_\n`;

            const mentionedJid = [senderJid];
            if (config?.OWNER_JID) mentionedJid.push(config.OWNER_JID);

            const contextStyle = { mentionedJid, ...getStyle() };

            // ═══════════════════════════════════
            // PICK MEDIA + SONG
            // ═══════════════════════════════════
            const media = await pickMedia(sock, senderJid);
            const songUrl = await pickSong();

            // ═══════════════════════════════════
            // SEND MEDIA (image or video) WITH CAPTION
            // ═══════════════════════════════════
            let mediaSent = false;

            if (media) {
                try {
                    const mediaPayload = media.buffer
                        ? media.buffer
                        : { url: media.url };

                    if (media.type === 'video') {
                        await sock.sendMessage(jid, {
                            video: mediaPayload,
                            caption,
                            mimetype: 'video/mp4',
                            contextInfo: contextStyle,
                        }, { quoted: msg });
                    } else {
                        await sock.sendMessage(jid, {
                            image: mediaPayload,
                            caption,
                            contextInfo: contextStyle,
                        }, { quoted: msg });
                    }
                    mediaSent = true;
                    console.log(`✅ Menu media sent (${media.type}${media.isFallback ? ' — PP fallback' : ''})`);
                } catch (mediaErr) {
                    console.warn(`⚠️ Menu media failed: ${mediaErr.message}`);

                    // If the media was a video, retry with an image from DB
                    if (media.type === 'video') {
                        try {
                            const imgs = await filterBySize(getImages());
                            if (imgs.length > 0) {
                                const fallbackImg = imgs[Math.floor(Math.random() * imgs.length)];
                                await sock.sendMessage(jid, {
                                    image: { url: fallbackImg.url },
                                    caption,
                                    contextInfo: contextStyle,
                                }, { quoted: msg });
                                mediaSent = true;
                                console.log('✅ Menu image sent (video→image fallback)');
                            }
                        } catch (imgErr) {
                            console.warn(`⚠️ Menu image fallback failed: ${imgErr.message}`);
                        }
                    }
                }
            }

            // ─── Ultimate fallback: profile pic ───
            if (!mediaSent) {
                console.log('⚠️ No media sent → trying profile picture');
                const ppBuf = await getProfilePicBuffer(sock, senderJid);
                if (ppBuf && ppBuf.length > 500) {
                    try {
                        await sock.sendMessage(jid, {
                            image: ppBuf,
                            caption,
                            contextInfo: contextStyle,
                        }, { quoted: msg });
                        mediaSent = true;
                        console.log('✅ Menu sent with profile picture');
                    } catch (ppErr) {
                        console.warn(`⚠️ Profile pic send failed: ${ppErr.message}`);
                    }
                }
            }

            // ─── Last resort: text only ───
            if (!mediaSent) {
                console.warn('⚠️ No media available → text-only menu');
                await sock.sendMessage(jid, {
                    text: caption,
                    contextInfo: contextStyle,
                }, { quoted: msg });
            }

            // ═══════════════════════════════════
            // SEND SONG (optional)
            // ═══════════════════════════════════
            if (songUrl) {
                try {
                    await sock.sendMessage(jid, {
                        audio: { url: songUrl },
                        mimetype: 'audio/mpeg',
                        ptt: false,
                    }, { quoted: msg });
                } catch (audioErr) {
                    console.log(`⚠️ Menu audio failed: ${audioErr.message}`);
                }
            }

        } catch (e) {
            console.error('❌ CRITICAL MENU ERROR:', e.message || e);

            // Ultimate text-only fallback
            try {
                const greeting = getGreeting();
                await sock.sendMessage(jid, {
                    text:
                        `╭━━〔 ⚡ *${BOT_INFO.name}* ⚡ 〕━━┈⊷\n` +
                        `┃\n` +
                        `┃  ${greeting.emoji} *${greeting.text}* ${greeting.icon}\n` +
                        `┃\n` +
                        `┃  📡 *Status* : 🟢 Operational\n` +
                        `┃  🔰 *Prefix* : [ . ]\n` +
                        `┃\n` +
                        `╰━━━━━━━━━━━━━━━━━┈⊷\n\n` +
                        `> ⚡ _Menu build encountered an exception._`,
                    contextInfo: getStyle(),
                }, { quoted: msg });
            } catch (finalErr) {
                console.error('❌ ULTIMATE FALLBACK ABORTED:', finalErr.message);
            }
        }
    },
};