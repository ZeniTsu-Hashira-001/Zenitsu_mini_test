//commands/attp.js
const axios = require('axios');
const { exec } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const webp = require('node-webpmux');

const execAsync = promisify(exec);

// ═══════════════════════════════════════
// FFMPEG PATH
// ═══════════════════════════════════════
let FFMPEG_PATH = 'ffmpeg';
try {
    const ffmpegStatic = require('ffmpeg-static');
    if (ffmpegStatic) FFMPEG_PATH = ffmpegStatic;
} catch (_) {}

// ═══════════════════════════════════════
// CONFIG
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

const DEFAULT_PACK = '🇿enitsu Mini';
const DEFAULT_AUTHOR = '모🅒🅨🅑🅔🅡🅝🅞🅥🅐 🌟';

const MAX_TEXT_LEN = 50;
const MAX_VIDEO_SEC = 6;
const MAX_OUTPUT_BYTES = 950 * 1024;       // WhatsApp animated WebP limit
const PROVIDER_TIMEOUT = 30000;            // 30s per provider
const UA =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// ═══════════════════════════════════════
// PROVIDERS (fallback cascade)
// ═══════════════════════════════════════
// Order: most reliable first. Each provider either returns binary media
// directly, or a JSON containing a URL to download.
const PROVIDERS = [
    {
        name: 'Deline',
        url: (t) => `https://api.deline.web.id/maker/attp?text=${encodeURIComponent(t)}`,
    },
    {
        name: 'Siputzx',
        url: (t) => `https://api.siputzx.my.id/api/maker/attp?text=${encodeURIComponent(t)}`,
    },
    {
        name: 'NexRay',
        url: (t) => `https://api.nexray.eu.cc/maker/attp?text=${encodeURIComponent(t)}`,
    },
    {
        name: 'PrinceTech',
        url: (t) => `https://api.princetechn.com/api/tools/ttp?apikey=prince&query=${encodeURIComponent(t)}`,
    },
    {
        name: 'Zenzxz',
        url: (t) => `https://api.zenzxz.my.id/maker/attp?text=${encodeURIComponent(t)}`,
    },
];

// ═══════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════

async function downloadBinary(url, timeout = 60000) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer',
        timeout,
        maxRedirects: 5,
        maxContentLength: 50 * 1024 * 1024,
        headers: { 'User-Agent': UA, 'Accept': '*/*' },
    });
    return {
        buffer: Buffer.from(res.data),
        contentType: (res.headers['content-type'] || '').toLowerCase(),
    };
}

function detectMediaType(buffer) {
    if (!buffer || buffer.length < 12) return 'unknown';
    if (buffer.slice(4, 8).toString('ascii') === 'ftyp') return 'mp4';
    const gifSig = buffer.slice(0, 6).toString('ascii');
    if (gifSig === 'GIF89a' || gifSig === 'GIF87a') return 'gif';
    if (buffer.slice(0, 4).toString('ascii') === 'RIFF' &&
        buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'webp';
    if (buffer.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
    if (buffer.slice(0, 3).toString('hex') === 'ffd8ff') return 'jpg';
    return 'unknown';
}

/**
 * Detect if a WebP buffer is animated (VP8X chunk + animation flag).
 */
function detectAnimatedWebP(buffer) {
    if (!buffer || buffer.length < 21) return false;
    if (buffer.slice(0, 4).toString('ascii') !== 'RIFF') return false;
    if (buffer.slice(8, 12).toString('ascii') !== 'WEBP') return false;
    const chunkType = buffer.slice(12, 16).toString('ascii');
    if (chunkType !== 'VP8X') return false;
    // VP8X: byte 20 is flags, bit 1 (0x02) = animation
    return (buffer[20] & 0x02) !== 0;
}

function extractUrlFromJson(data) {
    const paths = [
        'image_url', 'url', 'video', 'sticker', 'media',
        'result.url', 'result.video', 'result.sticker', 'result.image_url',
        'data.url', 'data.video', 'data.image_url', 'data.sticker',
    ];
    for (const p of paths) {
        const val = p.split('.').reduce((acc, k) => acc?.[k], data);
        if (typeof val === 'string' && val.startsWith('http')) return val;
    }
    if (typeof data.result === 'string' && data.result.startsWith('http')) {
        return data.result;
    }
    return null;
}

// ═══════════════════════════════════════
// FETCH FROM ONE PROVIDER
// ═══════════════════════════════════════

async function fetchFromProvider(provider, text) {
    console.log(`🎨 ${provider.name}: requesting...`);

    const res = await axios.get(provider.url(text), {
        responseType: 'arraybuffer',
        timeout: PROVIDER_TIMEOUT,
        maxRedirects: 5,
        maxContentLength: 50 * 1024 * 1024,
        headers: { 'User-Agent': UA, 'Accept': '*/*' },
    });

    const contentType = (res.headers['content-type'] || '').toLowerCase();
    let buffer = Buffer.from(res.data);

    // JSON response → extract URL and re-download
    if (contentType.includes('application/json') || contentType.includes('text/')) {
        let json;
        try { json = JSON.parse(buffer.toString('utf8')); }
        catch { throw new Error('Invalid JSON'); }

        if (json.success === false || json.status === 404 || json.status === 500) {
            throw new Error(json.message || json.error || `API status ${json.status}`);
        }

        const mediaUrl = extractUrlFromJson(json);
        if (!mediaUrl) throw new Error('No URL in JSON response');

        console.log(`   📥 ${provider.name}: downloading ${mediaUrl.substring(0, 70)}...`);
        const dl = await downloadBinary(mediaUrl);
        buffer = dl.buffer;
    }

    if (!buffer || buffer.length < 500) {
        throw new Error('Response too small or empty');
    }

    const mediaType = detectMediaType(buffer);
    console.log(`   ✅ ${provider.name}: ${mediaType}, ${(buffer.length / 1024).toFixed(1)} KB`);

    return { buffer, mediaType, provider: provider.name };
}

// ═══════════════════════════════════════
// CONVERT TO WEBP STICKER
// ═══════════════════════════════════════

async function convertToSticker(inputBuffer) {
    const tmpDir = os.tmpdir();
    const ts = Date.now();
    const inputPath = path.join(tmpDir, `attp_in_${ts}`);
    const outputPath = path.join(tmpDir, `attp_out_${ts}.webp`);

    fs.writeFileSync(inputPath, inputBuffer);

    // Unified command: works for MP4, GIF, PNG, APNG, static WebP.
    // Output WebP will be animated if input has multiple frames,
    // static if single frame. No -vsync 0 (deprecated/incompatible).
    const cmd =
        `"${FFMPEG_PATH}" -y -i "${inputPath}" ` +
        `-t ${MAX_VIDEO_SEC} ` +
        `-vf "fps=15,scale=512:512:force_original_aspect_ratio=decrease,` +
        `pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000" ` +
        `-c:v libwebp -preset default -loop 0 -an ` +
        `-quality 75 -compression_level 6 ` +
        `"${outputPath}"`;

    try {
        await execAsync(cmd, { timeout: 90000, maxBuffer: 50 * 1024 * 1024 });
    } catch (err) {
        try { fs.unlinkSync(inputPath); } catch (_) {}
        try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
        throw new Error(`FFmpeg failed: ${err.message.substring(0, 150)}`);
    }

    try { fs.unlinkSync(inputPath); } catch (_) {}

    if (!fs.existsSync(outputPath)) throw new Error('WebP output not created');

    let webpBuffer = fs.readFileSync(outputPath);
    try { fs.unlinkSync(outputPath); } catch (_) {}

    if (!webpBuffer || webpBuffer.length < 100) throw new Error('Empty WebP');

    // Safety re-encode if animated WebP exceeds WhatsApp limit
    if (webpBuffer.length > MAX_OUTPUT_BYTES) {
        console.warn(`⚠️ Output too big (${(webpBuffer.length / 1024).toFixed(0)} KB), re-encoding...`);
        fs.writeFileSync(inputPath, inputBuffer);
        const fallbackPath = path.join(tmpDir, `attp_small_${ts}.webp`);
        const fallbackCmd =
            `"${FFMPEG_PATH}" -y -i "${inputPath}" ` +
            `-t ${MAX_VIDEO_SEC} ` +
            `-vf "fps=10,scale=384:384:force_original_aspect_ratio=decrease,` +
            `pad=384:384:(ow-iw)/2:(oh-ih)/2:color=0x00000000" ` +
            `-c:v libwebp -preset default -loop 0 -an ` +
            `-quality 45 -compression_level 6 ` +
            `"${fallbackPath}"`;
        try {
            await execAsync(fallbackCmd, { timeout: 45000 });
            if (fs.existsSync(fallbackPath)) {
                webpBuffer = fs.readFileSync(fallbackPath);
                try { fs.unlinkSync(fallbackPath); } catch (_) {}
            }
        } catch (err2) {
            console.warn('⚠️ fallback re-encode failed:', err2.message);
        }
        try { fs.unlinkSync(inputPath); } catch (_) {}
    }

    const isAnimated = detectAnimatedWebP(webpBuffer);
    return { buffer: webpBuffer, isAnimated };
}

// ═══════════════════════════════════════
// METADATA
// ═══════════════════════════════════════

async function addMetadata(webpBuffer, packname, author) {
    try {
        const img = new webp.Image();
        await img.load(webpBuffer);

        const json = {
            'sticker-pack-id': crypto.randomBytes(32).toString('hex'),
            'sticker-pack-name': packname,
            'sticker-pack-publisher': author,
            emojis: ['✨'],
        };

        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
            0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
        ]);
        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;
        return await img.save(null);
    } catch (err) {
        console.warn('⚠️ Metadata failed:', err.message);
        return webpBuffer;
    }
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'attp',
    aliases: ['attpsticker', 'animatedtext', 'attpvideo'],
    category: 'maker',
    description: 'Generate animated text sticker with multi-source fallback',

    async execute({ sock, msg, args, jid }) {
        const from = jid || msg.key.remoteJid;

        // ─── Get text from args or quoted ───
        let text = args.join(' ').trim();
        if (!text) {
            const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage;
            if (quoted) {
                text = quoted.conversation || quoted.extendedTextMessage?.text || '';
            }
        }

        if (!text) {
            return sock.sendMessage(from, {
                text:
                    '✨ *ATTP — Animated Text Sticker*\n\n' +
                    '📌 *Usage:*\n' +
                    '`.attp <text>`\n' +
                    'Or reply to a message with `.attp`\n\n' +
                    '💡 *Examples:*\n' +
                    '`.attp Hello World`\n' +
                    '`.attp Zenitsu`\n\n' +
                    '🔄 *5 providers with automatic fallback*\n' +
                    '⚡ _Zenitsu ATTP_',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        if (text.length > MAX_TEXT_LEN) text = text.substring(0, MAX_TEXT_LEN);

        try { await sock.sendMessage(from, { react: { text: '⏳', key: msg.key } }); } catch (_) {}

        // ═══════════════════
        // TRY PROVIDERS (fallback cascade)
        // ═══════════════════
        const errors = [];
        let fetched = null;

        for (const provider of PROVIDERS) {
            try {
                fetched = await fetchFromProvider(provider, text);
                break;
            } catch (err) {
                console.warn(`⚠️ ${provider.name} failed: ${err.message}`);
                errors.push({ provider: provider.name, error: err.message });
            }
        }

        if (!fetched) {
            console.error('❌ ATTP: all providers failed');
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            const errLines = errors.map(e => `• ${e.provider}: ${e.error}`).join('\n');
            return sock.sendMessage(from, {
                text:
                    '❌ *ATTP Generation Failed*\n\n' +
                    'All sources failed:\n' +
                    `${errLines}\n\n` +
                    '⚡ _Try again in a moment._',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // CONVERT TO WEBP STICKER
        // ═══════════════════
        let webpBuffer, isAnimated;

        try {
            if (fetched.mediaType === 'webp') {
                // Already WebP — use directly
                webpBuffer = fetched.buffer;
                isAnimated = detectAnimatedWebP(webpBuffer);
                console.log(`📦 Already WebP (${isAnimated ? 'animated' : 'static'})`);
            } else {
                console.log(`🔄 Converting ${fetched.mediaType} → WebP...`);
                const converted = await convertToSticker(fetched.buffer);
                webpBuffer = converted.buffer;
                isAnimated = converted.isAnimated;
                console.log(`✅ Converted: ${(webpBuffer.length / 1024).toFixed(1)} KB, animated=${isAnimated}`);
            }
        } catch (convErr) {
            console.error('❌ Conversion failed:', convErr.message);
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}

            // Fallback: send raw media as video if MP4/GIF
            if (fetched.mediaType === 'mp4' || fetched.mediaType === 'gif') {
                try {
                    await sock.sendMessage(from, {
                        video: fetched.buffer,
                        mimetype: fetched.mediaType === 'gif' ? 'image/gif' : 'video/mp4',
                        caption: `✨ ATTP: ${text}\n\n⚡ _Zenitsu ATTP_`,
                    }, { quoted: msg });
                    try { await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }); } catch (_) {}
                    return;
                } catch (_) {}
            }

            return sock.sendMessage(from, {
                text: `❌ *Conversion failed*\n\n${convErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        // ═══════════════════
        // ADD METADATA
        // ═══════════════════
        const finalBuffer = await addMetadata(webpBuffer, DEFAULT_PACK, DEFAULT_AUTHOR);

        // ═══════════════════
        // SEND STICKER
        // ═══════════════════
        try {
            await sock.sendMessage(from, {
                sticker: finalBuffer,
                isAnimated,
                contextInfo: STYLE,
            }, { quoted: msg });

            try { await sock.sendMessage(from, { react: { text: '✅', key: msg.key } }); } catch (_) {}
            console.log(`✅ ATTP sent via ${fetched.provider} (${isAnimated ? 'animated' : 'static'})`);

        } catch (sendErr) {
            console.error('❌ ATTP send error:', sendErr.message);
            try { await sock.sendMessage(from, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(from, {
                text: `❌ *Failed to send sticker*\n\n${sendErr.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};