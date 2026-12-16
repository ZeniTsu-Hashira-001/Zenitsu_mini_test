//commands/morse.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');
const execAsync = promisify(exec);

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
// TABLE MORSE
// ═══════════════════════════════════════

const MORSE = {
    A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
    I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
    Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
    Y: '-.--', Z: '--..',
    0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
    5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.',
    '.': '.-.-.-', ',': '--..--', '?': '..--..', "'": '.----.', '!': '-.-.--',
    '/': '-..-.', '(': '-.--.', ')': '-.--.-', '&': '.-...', ':': '---...',
    ';': '-.-.-.', '=': '-...-', '+': '.-.-.', '-': '-....-', '_': '..--.-',
    '"': '.-..-.', '$': '...-..-', '@': '.--.-.',
};

const REVERSE_MORSE = Object.fromEntries(
    Object.entries(MORSE).map(([k, v]) => [v, k])
);

// ═══════════════════════════════════════
// ENCODE / DÉCODE
// ═══════════════════════════════════════

function textToMorse(text) {
    return text
        .toUpperCase()
        .split('')
        .map(ch => {
            if (ch === ' ') return '/';
            return MORSE[ch] || '';
        })
        .filter(Boolean)
        .join(' ');
}

function morseToText(morse) {
    return morse
        .trim()
        .split(/\s+/)
        .map(code => {
            if (code === '/') return ' ';
            return REVERSE_MORSE[code] || '?';
        })
        .join('');
}

// ═══════════════════════════════════════
// GÉNÉRATION AUDIO WAV → MP3
// ═══════════════════════════════════════

function generateMorseWav(morseCode) {
    const sampleRate = 8000;
    const freq = 800; // Hz
    const unitMs = 80; // durée d'un dit en ms
    const unitSamples = Math.round((unitMs / 1000) * sampleRate);

    const samples = [];

    const silence = (n) => {
        for (let i = 0; i < n; i++) samples.push(0);
    };
    const beep = (n) => {
        for (let i = 0; i < n; i++) {
            const t = i / sampleRate;
            samples.push(Math.round(Math.sin(2 * Math.PI * freq * t) * 30000));
        }
    };

    const tokens = morseCode.split(' ');
    for (let t = 0; t < tokens.length; t++) {
        const token = tokens[t];
        if (token === '/') {
            silence(unitSamples * 7);
            continue;
        }
        for (let i = 0; i < token.length; i++) {
            const sym = token[i];
            if (sym === '.') beep(unitSamples);
            else if (sym === '-') beep(unitSamples * 3);
            if (i < token.length - 1) silence(unitSamples);
        }
        if (t < tokens.length - 1 && tokens[t + 1] !== '/') {
            silence(unitSamples * 3);
        }
    }

    // WAV header
    const numSamples = samples.length;
    const buffer = Buffer.alloc(44 + numSamples * 2);
    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + numSamples * 2, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20); // PCM
    buffer.writeUInt16LE(1, 22); // mono
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(numSamples * 2, 40);

    for (let i = 0; i < numSamples; i++) {
        buffer.writeInt16LE(Math.max(-32768, Math.min(32767, samples[i])), 44 + i * 2);
    }

    return buffer;
}

async function wavToMp3(wavBuffer, tmpDir) {
    const wavPath = path.join(tmpDir, `morse_${Date.now()}.wav`);
    const mp3Path = path.join(tmpDir, `morse_${Date.now()}.mp3`);
    fs.writeFileSync(wavPath, wavBuffer);
    await execAsync(`ffmpeg -y -loglevel error -i "${wavPath}" -codec:a libmp3lame -b:a 64k "${mp3Path}"`, { timeout: 20000 });
    const mp3 = fs.readFileSync(mp3Path);
    try { fs.unlinkSync(wavPath); } catch (_) {}
    try { fs.unlinkSync(mp3Path); } catch (_) {}
    return mp3;
}

// ═══════════════════════════════════════
// COMMAND
// ═══════════════════════════════════════

module.exports = {
    name: 'morse',
    aliases: ['morsecode', 'cw'],
    category: 'tools',

    async execute({ sock, msg, args, jid }) {
        const raw = args.join(' ').trim();

        if (!raw) {
            return sock.sendMessage(jid, {
                text:
                    '📡 *Morse Code*\n\n' +
                    '⚡ *Usage:*\n' +
                    '.morse <texte> — encoder\n' +
                    '.morse -d <code> — décoder\n\n' +
                    '✨ *Exemples:*\n' +
                    '.morse SOS\n' +
                    '.morse -d ... --- ...',
                contextInfo: STYLE,
            }, { quoted: msg });
        }

        try { await sock.sendMessage(jid, { react: { text: '📡', key: msg.key } }); } catch (_) {}

        const isDecode = raw.startsWith('-d ');
        const payload = isDecode ? raw.slice(3).trim() : raw;

        try {
            if (isDecode) {
                // ─── Décodage ───
                const text = morseToText(payload);
                await sock.sendMessage(jid, {
                    text:
                        `📡 *Décodage Morse*\n\n` +
                        `🔣 *Code:* ${payload}\n` +
                        `📝 *Texte:* ${text}\n\n` +
                        '⚡ _Zenitsu Morse_',
                    contextInfo: STYLE,
                }, { quoted: msg });
            } else {
                // ─── Encodage + audio ───
                const morse = textToMorse(payload);
                if (!morse) throw new Error('Aucun caractère encodable');

                const wav = generateMorseWav(morse);
                const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'morse-'));
                const mp3 = await wavToMp3(wav, tmpDir);
                try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}

                await sock.sendMessage(jid, {
                    text:
                        `📡 *Encodage Morse*\n\n` +
                        `📝 *Texte:* ${payload}\n` +
                        `🔣 *Code:* ${morse}\n\n` +
                        '⚡ _Zenitsu Morse_',
                    contextInfo: STYLE,
                }, { quoted: msg });

                await sock.sendMessage(jid, {
                    audio: mp3,
                    mimetype: 'audio/mpeg',
                    ptt: false,
                    fileName: `morse_${Date.now()}.mp3`,
                }, { quoted: msg });
            }

            try { await sock.sendMessage(jid, { react: { text: '✅', key: msg.key } }); } catch (_) {}

        } catch (err) {
            console.error('❌ morse error:', err.message);
            try { await sock.sendMessage(jid, { react: { text: '❌', key: msg.key } }); } catch (_) {}
            await sock.sendMessage(jid, {
                text: `❌ *Erreur Morse*\n\n${err.message}`,
                contextInfo: STYLE,
            }, { quoted: msg });
        }
    },
};