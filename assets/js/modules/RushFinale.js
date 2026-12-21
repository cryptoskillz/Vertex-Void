// RushFinale.js - The end of the boss rush: the ghost comes for you, mocks you, and the portal waits on a switch.
// Room JSON "finale": {
//   "taunts":     [lines she says, in turn, until you hit the switch],
//   "flee":       the line she says when the portal opens (and she runs),
//   "keeper":     [the Keeper's lines once she has gone],
//   "ghostCycle": ms in each of her cycles here (default 8000)
// }
// It starts once the last boss is dead. She is the real ghost: the room becomes hers (she chases you,
// she can be shot, and after her first cycle the room goes red, the doors lock and her music plays).
// The room's lock switch stays down until then. When the room goes red it pops up, red, and standing
// on it or shooting it opens the portal, and she runs.
import { Globals } from './Globals.js';
import { SFX } from './Audio.js';
import { say } from './Narrator.js';

const CYCLE_MS = 8000;     // her cycle here: the room goes red (and the switch comes up) after one
const LINE_MS = 2600;      // each taunt, plus a little per letter
const STARTLE_MS = 700;    // the "!" before she runs
const WHITE = '#F8F8FF';

const stateOf = room => room?._finale;
const ghostOf = () => Globals.enemies.find(e => e.type === 'ghost' && e.finale && !e.isDead);
const lockSwitch = () => (Globals.switches || []).find(s => s.action === 'lock');

// Is the finale keeping the portal shut?
export function holdsPortal(room = Globals.roomData) {
    return !!room?.finale && stateOf(room)?.stage !== 'gone' && stateOf(room)?.stage !== 'flee';
}

// Is the finale's switch up, ready to be hit?
export function switchArmed(room = Globals.roomData) {
    return stateOf(room)?.stage === 'taunt' && !!stateOf(room).armed;
}

function spawnGhost(room) {
    const W = Globals.canvas.width, H = Globals.canvas.height, p = Globals.player;
    const inst = JSON.parse(JSON.stringify(Globals.enemyTemplates?.ghost || { type: 'ghost', hp: 2000000, speed: 1.2, damage: 1000, size: 50, shape: 'ghost', color: WHITE, moveType: { type: 'track' } }));
    const name = inst.displayName || 'Miss. Player';
    Object.assign(inst, {
        maxHp: inst.hp, finale: true, cycle: room.finale.ghostCycle || CYCLE_MS,
        ownLines: true, // only her taunts
        lore: { displayName: name, fullName: name, nickname: 'The Departed', title: name },
        // In from the far side of the room
        x: p.x > W / 2 ? 80 : W - 80, y: p.y > H / 2 ? 120 : H - 120,
        frozen: false, invulnerable: false, spawnTime: Date.now(),
    });
    Globals.enemies.push(inst);
    Globals.ghostSpawned = true;
    SFX.ghost();
    return inst;
}

function start(room, now) {
    room._finale = { stage: 'taunt', at: now, i: 0, line: null, lineUntil: now + 900, armed: false };
    Globals.floatingTexts = Globals.floatingTexts.filter(ft => ft.type !== 'speech'); // (the last boss's last words): hers is the only voice now
    spawnGhost(room);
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

// She runs: out of the enemies, and off the nearer side of the room
function flee(f, room, now) {
    const ghost = ghostOf(), W = Globals.canvas.width;
    f.stage = 'flee';
    f.at = now;
    f.line = room.finale.flee || null;
    f.lineUntil = now + STARTLE_MS + 1800;
    if (ghost) {
        f.ghost = { x: ghost.x, y: ghost.y, size: ghost.size || 50, alpha: 0.9 };
        Globals.enemies = Globals.enemies.filter(e => e !== ghost);
    }
    Globals.ghostSpawned = false;
    f.run = { dir: (f.ghost?.x ?? W / 2) < W / 2 ? -1 : 1, v: 0 };
    const s = lockSwitch();
    if (s) Object.assign(s, { hold: 'pressed', locked: true });
    SFX.doorUnlocked();
    SFX.scream?.();
    openPortal();
}

// As her walls close in, they push the switch in ahead of them, so it is never lost in the dark
function pushIn(s) {
    const W = Globals.canvas.width, H = Globals.canvas.height, gap = Globals.roomShrinkSize || 0;
    s.home = s.home || { x: s.x, y: s.y };
    const keep = (v, max) => { const lo = gap + s.size; return lo >= max / 2 ? max / 2 : Math.max(lo, Math.min(max - lo, v)); };
    s.x = keep(s.home.x, W);
    s.y = keep(s.home.y, H);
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
    const W = Globals.canvas.width, s = lockSwitch();

    if (f.stage === 'taunt') {
        if (now >= f.lineUntil) nextTaunt(f, room, now);
        const ghost = ghostOf();
        // Her second cycle: the room has gone red (or she's gone), so up comes the switch
        if (!f.armed && (!ghost || ghost.locksRoom || now - (ghost.spawnTime || now) > ghost.cycle)) {
            f.armed = true;
            SFX.roomUnlock?.();
        }
        if (s) Object.assign(s, f.armed ? { hold: 'armed', locked: false } : { hold: 'down', locked: true });
        if (s) pushIn(s);
        if (f.armed && hitSwitch(s || { x: W / 2, y: Globals.canvas.height * 0.78, size: 32 })) flee(f, room, now);
        return;
    }

    if (f.stage === 'flee') {
        const g = f.ghost;
        if (!g) { f.stage = 'gone'; f.line = null; say((room.finale.keeper || []).map(text => ({ keeper: text }))); return; }
        if (now - f.at < STARTLE_MS) { g.shake = 6; return; } // she sees it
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

// Over the enemies: her lines over the ghost while she taunts, and her running away
export function drawFinale(now = Date.now()) {
    const f = stateOf(Globals.roomData), ctx = Globals.ctx;
    if (!f || !ctx || f.stage === 'gone') return;
    if (f.stage === 'taunt') {
        const g = ghostOf();
        if (g && f.line && now < f.lineUntil) drawLine(ctx, f.line, g.x, g.y - (g.size || 50) * 1.3);
        return;
    }
    const g = f.ghost;
    if (!g) return;
    drawGhost(ctx, g, now);
    if (now - f.at < STARTLE_MS) drawLine(ctx, '!', g.x, g.y - g.size * 1.3);
    else if (f.line && now < f.lineUntil) drawLine(ctx, f.line, g.x, g.y - g.size * 1.3);
}
