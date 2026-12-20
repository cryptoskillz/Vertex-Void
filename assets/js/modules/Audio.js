import { Globals } from './Globals.js';
import { log } from './Utils.js';

// Global audio variable (exported for direct access if needed, but managing via helper is better)
// Initialized empty, updated via Game.js initGame once gameData is loaded
export let introMusic = new Audio();
introMusic.loop = true;
introMusic.volume = 0; // Start silent for fade-in
Globals.introMusic = introMusic;

// FADE HELPERS
export function fadeIn(audio, duration = 2000, targetVol = 0.4) {
    if (!audio) return;
    audio.volume = 0;
    audio.play().catch(e => log("Audio auto-play blocked", e));

    const step = 50; // ms
    const increment = targetVol / (duration / step);

    // Clear any existing fade interval
    if (audio.fadeInterval) clearInterval(audio.fadeInterval);

    audio.fadeInterval = setInterval(() => {
        if (audio.volume < targetVol) {
            audio.volume = Math.min(targetVol, audio.volume + increment);
        } else {
            audio.volume = targetVol;
            clearInterval(audio.fadeInterval);
            audio.fadeInterval = null;
        }
    }, step);
}

export function fadeOut(audio, duration = 1000) {
    if (!audio) return;

    const step = 50; // ms
    const decrement = audio.volume / (duration / step);

    if (audio.fadeInterval) clearInterval(audio.fadeInterval);

    audio.fadeInterval = setInterval(() => {
        if (audio.volume > 0) {
            audio.volume = Math.max(0, audio.volume - decrement);
        } else {
            audio.volume = 0;
            audio.pause();
            clearInterval(audio.fadeInterval);
            audio.fadeInterval = null;
        }
    }, step);
}

export function unlockAudio() {
    const audioCtx = Globals.audioCtx;
    if (audioCtx && audioCtx.state === 'suspended') {
        const resume = () => {
            audioCtx.resume().then(() => {
                document.removeEventListener('click', resume);
                document.removeEventListener('keydown', resume);
                document.removeEventListener('touchstart', resume);
                log("Audio Context Resumed");
            }).catch(e => console.error(e));
        };
        document.addEventListener('click', resume);
        document.addEventListener('keydown', resume);
        document.addEventListener('touchstart', resume);
    }
}

// SFX Helpers
function playTone(freq, type, duration, vol = 0.1) {
    if (!Globals.audioCtx || Globals.sfxMuted) return;
    const osc = Globals.audioCtx.createOscillator();
    const gain = Globals.audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, Globals.audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(Globals.audioCtx.destination);
    osc.start();
    osc.stop(Globals.audioCtx.currentTime + duration);
}

// A pitch slide with a warble on it (the squeeze room's warp): from one pitch to another over `duration`,
// wobbling `depth` Hz `rate` times a second
function playWarp(from, to, duration, vol, rate = 18, depth = 40, type = 'sawtooth') {
    const ctx = Globals.audioCtx;
    if (!ctx || Globals.sfxMuted) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator(), gain = ctx.createGain(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    lfo.frequency.setValueAtTime(rate, t);
    lfo.frequency.linearRampToValueAtTime(rate * 0.4, t + duration);
    lfoGain.gain.setValueAtTime(depth, t);
    lfoGain.gain.linearRampToValueAtTime(depth * 0.2, t + duration);
    lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1800, t);
    filter.frequency.exponentialRampToValueAtTime(500, t + duration);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(filter); filter.connect(gain); gain.connect(ctx.destination);
    osc.start(t); lfo.start(t);
    osc.stop(t + duration); lfo.stop(t + duration);
}

// One sonar ping: a clean high note that rings out, sliding down a touch, with a soft echo after it
function playPing(freq, vol, at = 0) {
    const ctx = Globals.audioCtx;
    if (!ctx || Globals.sfxMuted) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.94, t + 1.1);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(t); osc.stop(t + 1.15);
}

export const SFX = {
    // Secret Sense: a sonar ping and its echo, in a room that hides a secret wall
    sonar: (vol = 0.12) => {
        playPing(1320, vol);
        playPing(1320, vol * 0.35, 0.32);
    },
    // The squeeze room snaps in: a warped slide down, and a thump as it lands
    squeezeIn: (vol = 0.12) => {
        playWarp(520, 110, 0.45, vol, 22, 60);
        setTimeout(() => playTone(70, 'sine', 0.2, vol * 1.2), 380);
    },
    // ...and springs back out: a boingy warble up
    squeezeOut: (vol = 0.1) => playWarp(110, 480, 0.8, vol, 9, 70, 'triangle'),
    shoot: (vol = 0.2) => playTone(400, 'square', 0.1, vol),
    // A note (puzzle rooms play tunes and chimes with it)
    tone: (freq, type = 'triangle', duration = 0.12, vol = 0.12) => playTone(freq, type, duration, vol),
    // A puzzle done wrong: a low double buzz
    puzzleWrong: (vol = 0.12) => {
        playTone(140, 'sawtooth', 0.15, vol);
        setTimeout(() => playTone(110, 'sawtooth', 0.25, vol), 160);
    },
    explode: (vol = 0.1) => playTone(100, 'sawtooth', 0.3, vol),
    playerHit: (vol = 0.2) => playTone(150, 'sawtooth', 0.2, vol),
    click: (vol = 0.1) => playTone(800, 'sine', 0.05, vol),
    pop: (vol = 0.08) => playTone(1400, 'sine', 0.04, vol), // a bubble popping
    bump: (vol = 0.15) => { playTone(120, 'square', 0.06, vol); playTone(70, 'sine', 0.12, vol); }, // you bounce off an enemy
    doorLocked: (vol = 0.1) => playTone(150, 'sawtooth', 0.2, vol),
    doorUnlocked: (vol = 0.1) => playTone(800, 'triangle', 0.1, vol),
    // The room's doors slam shut: a heavy two-part clunk
    roomLock: (vol = 0.15) => {
        playTone(220, 'square', 0.08, vol);
        setTimeout(() => playTone(90, 'sawtooth', 0.25, vol), 90);
    },
    // The room is beaten and the doors open: a rising chime
    roomUnlock: (vol = 0.12) => {
        playTone(520, 'triangle', 0.1, vol);
        setTimeout(() => playTone(780, 'triangle', 0.18, vol), 110);
    },
    // The Keeper's THWACK: a sharp crack and a thud
    thwack: (vol = 0.18) => {
        playTone(1400, 'square', 0.03, vol);
        setTimeout(() => playTone(70, 'sawtooth', 0.18, vol), 25);
    },
    // Beat the speedy timer: a quick run up the scale
    speedy: (vol = 0.15) => {
        [660, 880, 1100, 1320].forEach((f, i) => setTimeout(() => playTone(f, 'square', 0.08, vol), i * 60));
    },
    ghost: (vol = 0.3) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(200, Globals.audioCtx.currentTime);
        osc.frequency.linearRampToValueAtTime(50, Globals.audioCtx.currentTime + 1.0);
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0, Globals.audioCtx.currentTime + 1.0);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 1.0);
    },
    ghostSpeak: (vol = 0.3) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'triangle'; // Clearer "voice"

        // Randomized pitch for "talking" variation
        const baseFreq = 300 + Math.random() * 200;

        osc.frequency.setValueAtTime(baseFreq, Globals.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.5, Globals.audioCtx.currentTime + 0.4); // Drop pitch

        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + 0.4);

        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.4);
    },
    scream: (vol = 0.2) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(800, Globals.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(100, Globals.audioCtx.currentTime + 0.5);
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.5);
    },
    yelp: (vol = 0.2) => playTone(600, 'triangle', 0.1, vol),
    powerDown: (vol = 0.1) => { playTone(220, 'sawtooth', 0.3, vol); playTone(110, 'square', 0.35, vol * 0.6); }, // a turret switching off
    pickup: (vol = 0.2) => playTone(1200, 'sine', 0.1, vol),
    coin: (vol = 0.2) => playTone(1500, 'square', 0.1, vol),
    coin: (vol = 0.2) => playTone(1500, 'square', 0.1, vol),
    atmDeposit: (vol = 0.2) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        // Cash Register style "Cha-Ching"
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1000, Globals.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(2000, Globals.audioCtx.currentTime + 0.15);
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.3);
    },
    atmWithdraw: (vol = 0.2) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        // Mechanical Dispenser "Brrr"
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(120, Globals.audioCtx.currentTime);
        osc.frequency.linearRampToValueAtTime(100, Globals.audioCtx.currentTime + 0.4);
        // Fast vibrato for mechanical sound
        const lfo = Globals.audioCtx.createOscillator();
        const lfoGain = Globals.audioCtx.createGain();
        lfo.type = 'square';
        lfo.frequency.value = 25; // 25Hz rumbling flutter
        lfoGain.gain.value = 50; // Pitch modulation depth
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        lfo.start();
        lfo.stop(Globals.audioCtx.currentTime + 0.4);

        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0, Globals.audioCtx.currentTime + 0.4);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.4);
    },
    //make this a cannot so / fail sound
    cantPickup: (vol = 0.2) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'sawtooth'; // Buzzer-like
        osc.frequency.setValueAtTime(150, Globals.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(50, Globals.audioCtx.currentTime + 0.2); // Pitch Drop
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.linearRampToValueAtTime(0, Globals.audioCtx.currentTime + 0.2);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.3);
    },
    restart: (vol = 0.2) => {
        // Sci-Fi "Teleport" Sound (Warp Up)
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(100, Globals.audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(800, Globals.audioCtx.currentTime + 0.5); // Warp!
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.5);
    },
    cantDoIt: (vol = 0.2) => {
        if (!Globals.audioCtx || Globals.sfxMuted) return;
        const osc = Globals.audioCtx.createOscillator();
        const gain = Globals.audioCtx.createGain();
        osc.type = 'square'; // Harsh "computer" error
        osc.frequency.setValueAtTime(150, Globals.audioCtx.currentTime);
        osc.frequency.linearRampToValueAtTime(50, Globals.audioCtx.currentTime + 0.3); // Pitch Drop failure
        gain.gain.setValueAtTime(vol, Globals.audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, Globals.audioCtx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(Globals.audioCtx.destination);
        osc.start();
        osc.stop(Globals.audioCtx.currentTime + 0.3);
    }
};
