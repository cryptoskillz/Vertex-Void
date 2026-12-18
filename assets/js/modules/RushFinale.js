// RushFinale.js - The end of the boss rush: the ghost comes to mock you, and the portal waits on a switch.
// Room JSON "finale": {
//   "taunts": [lines she says, in turn, until you hit the switch],
//   "flee":   the line she says when the portal opens (and she runs),
//   "keeper": [the Keeper's lines once she has gone],
//   "switch": { "x", "y", "size" }  (defaults: low in the middle of the room)
// }
// It starts once the last boss is dead. The portal stays shut until you stand on the switch or shoot it.
// She isn't an enemy: she can't hurt you, you can't hurt her, and she doesn't count as a threat.
import { Globals } from './Globals.js';
import { SFX } from './Audio.js';
import { say } from './Narrator.js';

const ARRIVE_MS = 1200;   // she fades in
const FIRST_LINE_MS = 600; // the switch works once she has started talking
const LINE_MS = 2600;      // each taunt, plus a little per letter
const STARTLE_MS = 700;    // the "!" before she runs
const WHITE = '#F8F8FF';

const stateOf = room => room?._finale;

// Is the finale keeping the portal shut?
export function holdsPortal(room = Globals.roomData) {
    return !!room?.finale && stateOf(room)?.stage !== 'gone' && stateOf(room)?.stage !== 'flee';
}

function start(room, now) {
    const W = Globals.canvas.width, H = Globals.canvas.height, sw = room.finale.switch || {};
    room._finale = {
        stage: 'arrive', at: now, i: 0, line: null, lineUntil: 0,
        ghost: { x: W / 2, y: H * 0.18, alpha: 0, size: 50 },
        switch: { x: sw.x ?? W / 2, y: sw.y ?? Math.round(H * 0.78), size: sw.size ?? 32, pressed: false },
    };
    SFX.ghost();
}

function nextTaunt(f, room, now) {
    const list = room.finale.taunts || [];
    if (!list.length) return;
    f.line = list[f.i++ % list.length];
    f.lineUntil = now + LINE_MS + f.line.length * 30;
    SFX.ghostSpeak?.();
}

function openPortal() {
    Object.assign(Globals.portal, { active: true, scrapping: false, finished: false, x: Globals.canvas.width / 2, y: Globals.canvas.height / 2 });
}

function hitSwitch(s) {
    const p = Globals.player;
    if (Math.hypot(p.x - s.x, p.y - s.y) < s.size + (p.size || 20) * 0.5) return true;
    const shot = (Globals.bullets || []).find(b => b.ownerType === 'player' && !b.markedForDeletion && Math.hypot(b.x - s.x, b.y - s.y) < s.size + (b.size || 5));
    if (shot) shot.markedForDeletion = true;
    return !!shot;
}

// Each frame
export function updateFinale(now = Date.now()) {
    const room = Globals.roomData;
    if (!room?.finale || !Globals.canvas) return;
    let f = stateOf(room);
    if (!f) {
        if (!room.isBoss || !Globals.bossKilled || Globals.enemies.some(e => !e.isDead && !e.indestructible)) return;
        start(room, now);
        f = stateOf(room);
    }
    const g = f.ghost, t = now - f.at, W = Globals.canvas.width, H = Globals.canvas.height;

    if (f.stage === 'arrive' || f.stage === 'taunt') {
        // She drifts about the top of the room, out of reach
        const tx = W / 2 + Math.sin(now / 1300) * W * 0.25, ty = H * 0.26 + Math.sin(now / 700) * 25;
        g.x += (tx - g.x) * 0.05;
        g.y += (ty - g.y) * 0.05;
        g.alpha = Math.min(0.85, t / ARRIVE_MS);
        if (f.stage === 'arrive' && t >= ARRIVE_MS) { f.stage = 'taunt'; f.at = now; nextTaunt(f, room, now); return; }
        if (f.stage === 'taunt') {
            if (now >= f.lineUntil) nextTaunt(f, room, now);
            if (t >= FIRST_LINE_MS && hitSwitch(f.switch)) {
                f.switch.pressed = true;
                f.stage = 'flee';
                f.at = now;
                f.line = room.finale.flee || null;
                f.lineUntil = now + STARTLE_MS + 1800;
                f.run = { dir: g.x < W / 2 ? -1 : 1, v: 0 }; // out the nearer side, away from the portal
                SFX.doorUnlocked();
                SFX.scream?.();
                openPortal();
            }
        }
        return;
    }

    if (f.stage === 'flee') {
        if (t < STARTLE_MS) { g.shake = 6; return; } // she sees it
        g.shake = 0;
        f.run.v = Math.min(22, f.run.v + 0.8);
        g.x += f.run.dir * f.run.v;
        g.y -= f.run.v * 0.15;
        g.alpha = Math.max(0, g.alpha - 0.012);
        if (g.x < -g.size * 2 || g.x > W + g.size * 2 || g.alpha <= 0) {
            f.stage = 'gone';
            f.line = null;
            say((room.finale.keeper || []).map(text => ({ keeper: text })));
        }
    }
}

function drawGhost(ctx, g, now) {
    const r = g.size, x = g.x + (g.shake ? (Math.random() - 0.5) * g.shake * 2 : 0), y = g.y + Math.sin(now / 300) * 4, h = r * 0.8;
    ctx.save();
    ctx.globalAlpha = g.alpha;
    ctx.shadowColor = WHITE;
    ctx.shadowBlur = 20;
    ctx.fillStyle = WHITE;
    ctx.beginPath();
    ctx.arc(x, y - r * 0.2, r, Math.PI, 0);
    ctx.lineTo(x + r, y + h);
    const waves = 3, ww = (r * 2) / waves;
    for (let i = 1; i <= waves; i++) ctx.quadraticCurveTo(x + r - ww * (i - 0.5), y + h - r * 0.3, x + r - ww * i, y + h);
    ctx.closePath();
    ctx.fill();
    // Eyes that follow you about
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'black';
    const p = Globals.player, d = Math.hypot(p.x - x, p.y - y) || 1, lx = (p.x - x) / d * r * 0.15, ly = (p.y - y) / d * r * 0.15;
    [-1, 1].forEach(s => { ctx.beginPath(); ctx.arc(x + s * r * 0.4 + lx, y - r * 0.2 + ly, r * (g.shake ? 0.38 : 0.3), 0, Math.PI * 2); ctx.fill(); });
    ctx.restore();
}

function drawLine(ctx, text, x, y) {
    ctx.save();
    ctx.font = "italic bold 17px 'Courier New'";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const half = ctx.measureText(text).width / 2 + 10;
    x = Math.max(half, Math.min(Globals.canvas.width - half, x));
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'black';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#d6eaf8';
    ctx.fillText(text, x, y);
    ctx.restore();
}

function drawSwitch(ctx, s, now) {
    const pulse = s.pressed ? 0 : (Math.sin(now / 250) + 1) / 2;
    ctx.save();
    ctx.fillStyle = '#2c3e50';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = s.pressed ? '#27ae60' : '#c0392b';
    ctx.beginPath(); ctx.arc(s.x, s.y + (s.pressed ? 3 : 0), s.size * 0.7, 0, Math.PI * 2); ctx.fill();
    if (!s.pressed) {
        ctx.strokeStyle = `rgba(231, 76, 60, ${0.3 + 0.5 * pulse})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.size + 6 + pulse * 8, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
}

// On the floor, under the player
export function drawFinaleSwitch(now = Date.now()) {
    const f = stateOf(Globals.roomData);
    if (f && Globals.ctx) drawSwitch(Globals.ctx, f.switch, now);
}

// Over the enemies
export function drawFinale(now = Date.now()) {
    const f = stateOf(Globals.roomData), ctx = Globals.ctx;
    if (!f || !ctx || f.stage === 'gone') return;
    drawGhost(ctx, f.ghost, now);
    const g = f.ghost;
    if (f.stage === 'flee' && now - f.at < STARTLE_MS) drawLine(ctx, '!', g.x, g.y - g.size * 1.3);
    else if (f.line && now < f.lineUntil) drawLine(ctx, f.line, g.x, g.y - g.size * 1.3);
}
