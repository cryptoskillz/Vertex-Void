// Wave.js - the picture of a wave room: once the frame is drawn, its rows and then its columns are slid along
// a moving cosine, so the walls, the doors and everything between them ripple together.
// Only the picture moves. Where things really are, and the controls, stay the same.
import { Globals } from './Globals.js';

const SIZE = 16;          // px the picture slides each way at full strength
const LENGTH = 260;       // px from one crest to the next
const SPEED = 2.6;        // radians a second
const STRIP = 2;          // px: thin enough that the steps don't show
const EDGE = 4;           // the room's border, drawn here so that it bends too
const FLOOR = '#3d2f26';  // the canvas colours in style.css

let amount = 0;           // 0 (off) to 1
let buffers = null;

export const waveAmount = () => amount;

export function setWave(value) {
    amount = Math.max(0, Math.min(1, value));
    // The straight border and floor of the canvas itself are hidden while the picture has its own
    Globals.canvas?.classList?.toggle('wave', amount > 0);
}

// How far the picture is slid at this distance along the room
export const waveShift = (along, seconds, size = SIZE) => size * Math.cos(along * 2 * Math.PI / LENGTH + seconds * SPEED);

function getBuffers(w, h) {
    buffers ||= [0, 1].map(() => document.createElement('canvas'));
    buffers.forEach(b => { if (b.width !== w || b.height !== h) { b.width = w; b.height = h; } });
    return buffers.map(b => b.getContext('2d'));
}

// Bend the frame that has just been drawn. Much gentler for people who ask their system for less motion.
export function drawWave() {
    if (!amount) return;
    const { canvas, ctx } = Globals, t = Date.now() / 1000;
    const size = SIZE * amount * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1);
    const pad = SIZE + EDGE, w = canvas.width + 2 * pad, h = canvas.height + 2 * pad;
    const [a, b] = getBuffers(w, h);

    // The room as it is, with its floor and border
    a.clearRect(0, 0, w, h);
    a.fillStyle = '#000';
    a.fillRect(SIZE, SIZE, w - 2 * SIZE, h - 2 * SIZE);
    a.fillStyle = FLOOR;
    a.fillRect(pad, pad, canvas.width, canvas.height);
    a.drawImage(canvas, pad, pad);

    // Rows slide sideways, then columns slide up and down
    b.clearRect(0, 0, w, h);
    for (let y = 0; y < h; y += STRIP) b.drawImage(a.canvas, 0, y, w, STRIP, waveShift(y, t, size), y, w, STRIP);
    a.clearRect(0, 0, w, h);
    for (let x = 0; x < w; x += STRIP) a.drawImage(b.canvas, x, 0, STRIP, h, x, waveShift(x, t * 0.8, size), STRIP, h);

    // Back on screen, a little smaller so the crests fit (only as much smaller as the wave is strong)
    const crop = (1 - amount) * pad;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.shadowBlur = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(a.canvas, crop, crop, w - 2 * crop, h - 2 * crop, 0, 0, canvas.width, canvas.height);
    ctx.restore();
}
