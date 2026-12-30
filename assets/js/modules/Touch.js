// Touch.js - play on a phone or tablet, held sideways.
//
// The touch controls are one more joypad: Gamepad.js reads touchPad() as it reads a real pad, so they hold the
// same keys down and everything works the same (backwards rooms, the ghost answering pause, holding USE to pay...).
//
//   PLAY      left half: a stick appears under your thumb and moves you. Right half: another aims and shoots,
//             8 ways. Buttons for USE (Space), BOMB (B, once you have had one) and pause (P).
//   TITLE     tap to start, tap the arrows to pick a character, tap a line to do what it says
//   a menu    its own buttons, tapped
//
// They show on a device whose main pointer is a finger, or as soon as a finger touches the screen, and go away
// when you press a key or a pad button. <body class="touch"> is on while they are in use: it gives the phone
// layout (style.css, Viewport.js, HUD.js). Held upright, the game pauses and asks you to turn the phone.

import { Globals } from './Globals.js';
import { STATES } from './Constants.js';
import { hasSeen } from './HUD.js';
import { pauseIfPlaying } from './Input.js';

const RADIUS = 46;      // how far the stick's knob goes from its middle (px); pull further and the stick follows
const DEAD = 10;        // a thumb this close to the middle isn't pushing
const TAP_MS = 90;      // even the quickest tap holds its pad button this long (the game looks once a frame)

const BUTTON = { A: 0, B: 1, Y: 3, LB: 4, RB: 5, SELECT: 8, START: 9, LEFT: 14, RIGHT: 15 }; // as in Gamepad.js

const sticks = { move: null, aim: null };   // { id, x0, y0, x, y } while a thumb is on it
const pressed = new Map();                  // pointer id -> the pad button it holds
const taps = new Map();                     // pad button -> when a tap lets go of it
let ui = null, onUse = null, lastBombs = null;

export const touching = () => !!Globals.usingPad && Globals.padStyle === 'touch';

// A stick as two axes: a full push in the thumb's direction, or nothing
function axesOf(s) {
    if (!s) return [0, 0];
    const dx = s.x - s.x0, dy = s.y - s.y0, d = Math.hypot(dx, dy);
    return d < DEAD ? [0, 0] : [dx / d, dy / d];
}

// What the thumbs are doing, as a joypad (null when touch isn't in use)
export function touchPad() {
    if (!touching()) return null;
    showControls();
    const buttons = [], now = performance.now();
    for (const b of pressed.values()) buttons[b] = true;
    for (const [b, until] of taps) if (now < until) buttons[b] = true; else taps.delete(b);
    return { buttons, axes: [...axesOf(sticks.move), ...axesOf(sticks.aim)] };
}

// The controls show in play only. A menu over the game has its own buttons, and covers them.
function showControls() {
    const on = Globals.gameState === STATES.PLAY && !Globals.isUnlocking;
    if (ui.classList.contains('on') !== on) { ui.classList.toggle('on', on); if (!on) letGo(); }
    if (!on) return;
    const bombs = Globals.player?.inventory?.bombs || 0, seen = bombs > 0 || hasSeen('bombs');
    const label = seen ? String(bombs) : '';
    if (label !== lastBombs) {
        lastBombs = label;
        const b = ui.querySelector('.touch-bomb');
        b.hidden = !seen;
        b.classList.toggle('empty', !bombs);
        b.querySelector('i').textContent = label;
    }
}

function letGo() {
    pressed.clear();
    taps.clear();
    ui.querySelectorAll('.held').forEach(b => b.classList.remove('held'));
    for (const name in sticks) { sticks[name] = null; drawStick(name); }
}

function drawStick(name) {
    const el = ui.querySelector(`.touch-stick.${name}`), s = sticks[name];
    el.classList.toggle('held', !!s);
    el.style.left = s ? `${s.x0}px` : '';
    el.style.top = s ? `${s.y0}px` : '';
    el.style.bottom = el.style.right = s ? 'auto' : '';
    const dx = s ? s.x - s.x0 : 0, dy = s ? s.y - s.y0 : 0, k = Math.min(1, RADIUS / (Math.hypot(dx, dy) || 1));
    el.firstElementChild.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
}

function buildControls() {
    ui = document.createElement('div');
    ui.id = 'touch-ui';
    ui.innerHTML = `
        <div class="touch-stick move"><b></b><span>MOVE</span></div>
        <div class="touch-stick aim"><b></b><span>SHOOT</span></div>
        <button type="button" class="touch-btn touch-bomb" data-pad="${BUTTON.B}" aria-label="Bomb" hidden>BOMB<i></i></button>
        <button type="button" class="touch-btn touch-use" data-pad="${BUTTON.A}" aria-label="Use">USE</button>
        <button type="button" class="touch-btn touch-pause" data-pad="${BUTTON.START}" aria-label="Pause"><svg viewBox="0 0 16 16" width="16" height="16"><path fill="currentColor" d="M3 2h4v12H3zM9 2h4v12H9z"/></svg></button>
        <button type="button" class="touch-btn touch-full" aria-label="Full screen"><svg viewBox="0 0 16 16" width="16" height="16"><path fill="none" stroke="currentColor" stroke-width="2" d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/></svg></button>`;
    document.body.appendChild(ui);

    ui.addEventListener('pointerdown', e => {
        const btn = e.target.closest('.touch-btn');
        // Each finger keeps reporting here wherever it slides to
        try { ui.setPointerCapture(e.pointerId); } catch (err) { /* the finger has already gone */ }
        if (btn) {
            if (btn.dataset.pad) { pressed.set(e.pointerId, Number(btn.dataset.pad)); tap(Number(btn.dataset.pad)); btn.classList.add('held'); btn.dataset.finger = e.pointerId; }
            return;
        }
        const name = e.clientX < window.innerWidth / 2 ? 'move' : 'aim';
        if (sticks[name]) return; // another thumb has it
        sticks[name] = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY };
        drawStick(name);
    });
    ui.addEventListener('pointermove', e => {
        for (const name in sticks) {
            const s = sticks[name];
            if (s?.id !== e.pointerId) continue;
            s.x = e.clientX; s.y = e.clientY;
            // Pulled past the edge: the stick comes along, so turning back answers at once
            const dx = s.x - s.x0, dy = s.y - s.y0, over = Math.hypot(dx, dy) - RADIUS;
            if (over > 0) { const d = over + RADIUS; s.x0 += dx / d * over; s.y0 += dy / d * over; }
            drawStick(name);
        }
    });
    const up = e => {
        pressed.delete(e.pointerId);
        ui.querySelectorAll('.held[data-finger]').forEach(b => { if (Number(b.dataset.finger) === e.pointerId) { b.classList.remove('held'); delete b.dataset.finger; } });
        for (const name in sticks) if (sticks[name]?.id === e.pointerId) { sticks[name] = null; drawStick(name); }
    };
    ui.addEventListener('pointerup', up);
    ui.addEventListener('pointercancel', up);

    // Full screen, where the browser has it (Android; on an iPhone, Add to Home Screen does the same)
    const full = ui.querySelector('.touch-full');
    full.hidden = !document.documentElement.requestFullscreen || matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
    // (pointerup, not click: the captured pointer's click goes to the layer, not the button)
    full.addEventListener('pointerdown', e => { e.stopPropagation(); });
    full.addEventListener('click', toggleFullscreen);

    const turn = document.createElement('div');
    turn.id = 'turn-phone';
    turn.innerHTML = '<svg viewBox="0 0 64 64" width="72" height="72" aria-hidden="true"><rect x="8" y="20" width="48" height="26" rx="4" fill="none" stroke="#5dade2" stroke-width="3"/><path d="M22 10a22 22 0 0 1 22 0M44 10l-7-1M44 10l-2-7" fill="none" stroke="#9b59b6" stroke-width="3"/></svg><span>Turn your phone sideways</span>';
    turn.addEventListener('click', () => { if (!full.hidden && !document.fullscreenElement) toggleFullscreen(); }); // (full screen can turn it for you)
    document.body.appendChild(turn);
}

async function toggleFullscreen() {
    try {
        if (document.fullscreenElement) { await document.exitFullscreen(); return; }
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        await screen.orientation?.lock?.('landscape');
    } catch (e) { /* not allowed here: play on as you are */ }
}

const tap = button => taps.set(button, performance.now() + TAP_MS);

// Screens with no buttons of their own: a tap is the pad button that does the same
function tapScreen(e) {
    if (e.pointerType === 'mouse' || !touching()) return;
    const at = e.target;
    if (Globals.gameState === STATES.CREDITS) { tap(BUTTON.A); return; }
    if (Globals.gameState !== STATES.START || !at.closest?.('#welcome') || at.closest('input')) return;
    const does = at.closest('[data-tap]')?.dataset.tap;
    tap(BUTTON[does] ?? BUTTON.A);
}

const portrait = matchMedia('(orientation: portrait)');

// use: Gamepad.js's usePad, which says what you are playing with
export function setupTouch(use) {
    onUse = () => { if (!touching()) use('touch'); };
    buildControls();
    window.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') onUse(); }, true);
    window.addEventListener('pointerup', tapScreen);
    // Only the end of a touch lets a browser start sound. Every time: a phone stops it when you leave the game
    window.addEventListener('touchend', () => { if (Globals.audioCtx && Globals.audioCtx.state !== 'running') Globals.audioCtx.resume().catch(() => { }); });
    // No pinching (iPhones ignore the page's own setting), and no menu from a long press on a control
    document.addEventListener('gesturestart', e => e.preventDefault());
    window.addEventListener('contextmenu', e => { if (touching() && e.target.tagName !== 'INPUT') e.preventDefault(); });
    window.addEventListener('blur', letGo);
    portrait.addEventListener('change', () => { if (portrait.matches && touching()) { letGo(); pauseIfPlaying(); } });
    if (matchMedia('(pointer: coarse)').matches) onUse();
}
