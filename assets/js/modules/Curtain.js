// Curtain.js - Hides the old room while a level loads, a restart or a new run, and fades the new one in.
// close() drops a black curtain over the game (quickly, so the restart glitch still shows for a moment);
// open() lifts it once the new room has been drawn. Play starting (RUN_STARTED) always opens it,
// and it never stays shut for more than a few seconds whatever happens.
// Walking through a door fades the new room in from black instead (fadeRoom / drawRoomFade).
import { Globals } from './Globals.js';
import { on, EVENTS } from './Events.js';

const ROOM_FADE_MS = 220;
let safety = null;
let roomFadeAt = 0;

function element() {
    let el = document.getElementById('curtain');
    if (!el) {
        el = document.createElement('div');
        el.id = 'curtain';
        document.body.appendChild(el);
    }
    return el;
}

export function close() {
    const el = element();
    el.classList.add('shut');
    clearTimeout(safety);
    safety = setTimeout(open, 6000);
}

export function open() {
    clearTimeout(safety);
    // Two frames: one for the new room to draw, one for the browser to show it
    requestAnimationFrame(() => requestAnimationFrame(() => element().classList.remove('shut')));
}

export const isShut = () => element().classList.contains('shut');

// A door: the new room comes up out of the dark
export function fadeRoom() { roomFadeAt = Date.now(); }

export function drawRoomFade() {
    const k = (Date.now() - roomFadeAt) / ROOM_FADE_MS;
    if (k >= 1 || !Globals.ctx) return;
    const { ctx, canvas } = Globals;
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${0.85 * (1 - k) * (1 - k)})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
}

export function setupCurtain() {
    on(EVENTS.RUN_STARTED, open);
    on(EVENTS.ROOM_ENTERED, fadeRoom);
}
