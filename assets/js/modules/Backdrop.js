// Backdrop.js - the space around the room, while a twist moves the room about (Rotate, Spiral, Dizzy,
// Wobble, Wave, Seasick). A full-window canvas behind the game: instead of the plain page, a slow swirl that
// turns with a turning room, rings that sway with a wobbling one, and lines that ripple with a wave.
// Purple for a room's own twist, red when the ghost brought it in. It fades in and out, and is calmer for
// people who ask their system for less motion. Only the picture: nothing here touches the game.
import { Globals } from './Globals.js';
import { roomModifier } from './RoomModifiers.js';
import { roomAngle, swayAmount, squeezeBox, squeezeWarp } from './ModifierEffects.js';
import { viewRect } from './Viewport.js';
import { waveAmount } from './Wave.js';

let cvs = null, ctx = null, squeezeClock = 0;
const fade = { rotate: 0, wobble: 0, wave: 0, squeeze: 0 };

function canvasFor() {
    if (cvs) return cvs;
    cvs = document.createElement('canvas');
    cvs.id = 'twist-backdrop';
    cvs.setAttribute('aria-hidden', 'true');
    Object.assign(cvs.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', zIndex: '-1', pointerEvents: 'none', border: 'none', boxShadow: 'none', background: 'none' });
    document.body.prepend(cvs);
    ctx = cvs.getContext('2d');
    return cvs;
}

export function drawBackdrop() {
    const on = Globals.gameState === 1;
    const want = {
        rotate: on && Math.abs(roomAngle()) > 0.001 ? 1 : 0,
        wobble: on ? Math.min(1, swayAmount()) : 0,
        wave: on ? waveAmount() : 0,
        squeeze: on && (() => { const b = squeezeBox(); return b.l + b.t + b.r + b.b > 1; })() ? 1 : 0,
    };
    let any = false;
    for (const k in fade) { fade[k] += (want[k] - fade[k]) * 0.04; if (fade[k] < 0.005 && !want[k]) fade[k] = 0; any ||= fade[k] > 0; }
    if (!any) { if (cvs && cvs.style.display !== 'none') { ctx.clearRect(0, 0, cvs.width, cvs.height); cvs.style.display = 'none'; } return; }
    const c = canvasFor();
    c.style.display = '';
    const dpr = Math.min(2, window.devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const room = Globals.roomData, mod = roomModifier();
    const ghost = !!mod && mod === room?.ghostModifier;
    const hue = ghost ? '231, 76, 60' : '155, 89, 182';
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.3 : 1;
    const t = Date.now() / 1000 * calm;
    const r = Globals.canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, far = Math.hypot(W, H);

    // A turning room: a vortex of spiral arms, turning with the room (a little faster), drawn into the middle
    if (fade.rotate) {
        const turn = roomAngle() * Math.PI / 180 * 1.4 + t * 0.15;
        const arms = 7;
        ctx.save();
        ctx.translate(cx, cy);
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, far / 2);
        glow.addColorStop(0, `rgba(${hue}, ${0.35 * fade.rotate})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(-far, -far, far * 2, far * 2);
        for (let a = 0; a < arms; a++) {
            ctx.beginPath();
            for (let i = 0; i <= 80; i++) {
                const d = i / 80 * far / 2 + 20, th = turn + a * Math.PI * 2 / arms + Math.log(d) * 1.6;
                const x = Math.cos(th) * d, y = Math.sin(th) * d;
                i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.strokeStyle = `rgba(${hue}, ${0.22 * fade.rotate})`;
            ctx.lineWidth = 18;
            ctx.stroke();
            ctx.strokeStyle = `rgba(255,255,255, ${0.05 * fade.rotate})`;
            ctx.lineWidth = 2;
            ctx.stroke();
        }
        // Specks being drawn in
        for (let i = 0; i < 60; i++) {
            const k = ((i * 0.618 + t * 0.12) % 1), d = (1 - k) * far / 2, th = turn * 1.5 + i * 2.4 + k * 4;
            ctx.fillStyle = `rgba(255,255,255, ${0.5 * k * fade.rotate})`;
            ctx.fillRect(Math.cos(th) * d, Math.sin(th) * d, 2, 2);
        }
        ctx.restore();
    }

    // A wobbling room: rings spreading out from it, swaying as they go
    if (fade.wobble) {
        ctx.save();
        for (let i = 0; i < 12; i++) {
            const k = (i / 12 + t * 0.08) % 1, rad = 60 + k * far / 2;
            const sx = Math.sin(t * 1.7 + i) * 18 * k, sy = Math.cos(t * 2.3 + i) * 14 * k;
            ctx.beginPath();
            ctx.ellipse(cx + sx, cy + sy, rad * (1 + 0.05 * Math.sin(t * 1.3 + i)), rad * 0.62, Math.sin(t * 1.1) * 0.08, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(${hue}, ${0.6 * (1 - k * 0.7) * fade.wobble})`;
            ctx.lineWidth = 3 + 8 * (1 - k);
            ctx.stroke();
        }
        ctx.restore();
    }

    // A squeezed room: frames closing in on what is left of it, as if the room is being pressed smaller,
    // rushing in faster while it snaps, with streaks pointing in at it
    if (fade.squeeze) {
        const v = viewRect(Globals.canvas), rush = Math.min(1, squeezeWarp() / 30);
        const speed = 0.25 + rush * 1.6;
        squeezeClock += speed / 60;
        ctx.save();
        const glow = ctx.createRadialGradient(v.left + v.width / 2, v.top + v.height / 2, Math.min(v.width, v.height) / 2, v.left + v.width / 2, v.top + v.height / 2, far / 1.6);
        glow.addColorStop(0, `rgba(${hue}, ${(0.28 + 0.25 * rush) * fade.squeeze})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
        for (let i = 0; i < 9; i++) {
            const k = 1 - ((i / 9 + squeezeClock) % 1); // 1 far out, 0 at the room
            const pad = 6 + k * k * far / 2;
            ctx.strokeStyle = `rgba(${hue}, ${(0.5 * (1 - k) + 0.05) * fade.squeeze})`;
            ctx.lineWidth = 2 + 5 * (1 - k);
            ctx.strokeRect(v.left - pad, v.top - pad, v.width + pad * 2, v.height + pad * 2);
        }
        // Streaks pointing in at the room
        const n = 40, cx2 = v.left + v.width / 2, cy2 = v.top + v.height / 2;
        for (let i = 0; i < n; i++) {
            const th = i * 2.399, k = 1 - ((i * 0.37 + squeezeClock * 1.5) % 1);
            const d0 = Math.max(v.width, v.height) / 2 + 20 + k * far / 2, len = 30 + 80 * rush;
            ctx.strokeStyle = `rgba(255,255,255, ${(0.08 + 0.3 * rush) * (1 - k) * fade.squeeze})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(cx2 + Math.cos(th) * d0, cy2 + Math.sin(th) * d0);
            ctx.lineTo(cx2 + Math.cos(th) * (d0 + len), cy2 + Math.sin(th) * (d0 + len));
            ctx.stroke();
        }
        ctx.restore();
    }

    // A wave room: lines across the window, rippling on the same kind of moving cosine as the room
    if (fade.wave) {
        ctx.save();
        const gap = 34;
        for (let y = -gap; y < H + gap; y += gap) {
            ctx.beginPath();
            for (let x = 0; x <= W; x += 12) {
                const yy = y + Math.cos(x / 260 * Math.PI * 2 + t * 2.6 + y * 0.01) * 16 + Math.sin(x / 90 + t * 1.3) * 4;
                x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy);
            }
            const near = 1 - Math.min(1, Math.abs(y - cy) / (H / 1.4));
            ctx.strokeStyle = `rgba(${hue}, ${(0.12 + 0.25 * near) * fade.wave})`;
            ctx.lineWidth = 2 + 3 * near;
            ctx.stroke();
        }
        ctx.restore();
    }
}
