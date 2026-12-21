import { viewRect } from './Viewport.js';
// Escape.js - The lock switch is the way out of a room you can't (or won't) beat (Chris, 20 Dec).
// While the doors are shut the lock switch stands up. Step on it and a chain of 3 to 5 switches starts:
// one at a time, somewhere on the floor you can get to (no counter: you never know which is the last). Step on the last and the room gives up: the doors
// open, the enemies run off, a puzzle counts as skipped. Nothing is earned: no clear drops, no bonuses, no
// streaks, no speedy time, no boss prize. It's how a pacifist gets through, and how nobody gets soft locked.
//   - Boss rooms: only for a pacifist (no gun and no bombs). With either you can fight, so no switch.
//   - The ghost's lock: the switch goes down like the doors and can't be pressed. Special bombs only.
//   - Puzzle rooms: down while the puzzle can still be done. It rises once it can't (Puzzles.js unsolvable:
//     a part walled off with no bomb, blocks jammed with no reset plate), and the Keeper says the room is beyond you.
//   - The boss rush finale has its own use for the switch (RushFinale.js), so no escape there.
//   - Shut in by crates with no bomb (Puzzles.js updateBoxedIn), or a fight you can't reach (Gift.js): the
//     Keeper won't help, but the switch comes to you. The chain then stays in your pocket of floor, and the
//     last one breaks you out.
import { hasGun, canBomb, armed } from './Armed.js';
import { Globals } from './Globals.js';
import { SFX } from './Audio.js';
import { emit, on, EVENTS } from './Events.js';
import { reachMap, canReach, getObstacles } from './Obstacles.js';
import { rushWaves } from './RushWaves.js';
import { puzzlePending, escapePuzzle, breakOut } from './Puzzles.js';

const MIN = 3, MAX = 5;          // how many switches in a chain
const SIZE = 30;                 // an escape switch (the lock switch's size)
const FAR = 160;                 // the next one is at least this far from you, if it can be
const RUN_MS = 1400;             // how long the runners take to get out
const FIZZLE_MS = 900;           // how long a turret (or something stuck) takes to power down and go
const READY_MS = 400;            // a switch has to have popped up before it counts (a tiny pocket puts it under you)

// Armed: a gun, or a bomb to throw (Armed.js). A boss can only be escaped by someone with neither
export { canBomb, armed };
// The ghost has you locked in: only her special bombs get you out
export const ghostLocked = () => (Globals.enemies || []).some(e => e.type === 'ghost' && e.locksRoom && !e.isDead);

const stateOf = (room = Globals.roomData) => room?._escape;
export const escaping = (room = Globals.roomData) => stateOf(room)?.stage === 'chain';
export const escaped = (room = Globals.roomData) => stateOf(room)?.stage === 'done';

const liveEnemies = () => (Globals.enemies || []).some(e => !e.isDead && !e.indestructible && e.type !== 'ghost' && e.type !== 'ghost_trophy');

// A puzzle that can still be done keeps the switch down (Chris, 20 Dec: only when it can't be solved). With
// enemies still about it's up, but their escape leaves the puzzle for you to do.
export const puzzleInert = (room = Globals.roomData) =>
    !!room?.puzzle && puzzlePending(room) && !room._pz?.unsolvable && !liveEnemies();

// Does the lock switch work in this room right now? (pocket: it came to you because you're shut in)
export function canEscape(room = Globals.roomData, pocket = false) {
    if (!room || room.finale || stateOf(room) || ghostLocked()) return false;
    if (pocket) return true;
    if (!Globals.isRoomLocked?.() || puzzleInert(room)) return false;
    return !room.isBoss || !armed();
}

// Is the lock switch held down? In a boss room it is while you can fight (a gun or a bomb): you see it, pressed
// in like the doors, and it rises if you're a pacifist (or it's your way out of crates). Switches.js draws it down.
export const switchHidden = (room = Globals.roomData, s) => !!room?.isBoss && !s?.pocket && !escaping(room) && armed();

// --- Where a switch can go ---

// Everything in a puzzle that's on the floor: pads, blocks, tiles, targets, the claw cabinet, conveyors...
export function puzzleBoxes(room) {
    const out = [];
    const walk = (v) => {
        if (!v || typeof v !== 'object') return;
        if (Array.isArray(v)) return v.forEach(walk);
        if (typeof v.x === 'number' && typeof v.y === 'number') {
            if (v.cols || v.rows) { // a grid of tiles
                const size = v.size || 80, gap = v.gap ?? 24;
                out.push({ x: v.x, y: v.y, w: (v.cols || 3) * (size + gap), h: (v.rows || 3) * (size + gap) });
            } else if (v.w && v.h) out.push({ x: v.x, y: v.y, w: v.w, h: v.h });
            else { const r = (v.size || 40) / 2 + 10; out.push({ x: v.x - r, y: v.y - r, w: r * 2, h: r * 2 }); }
        }
        Object.values(v).forEach(walk);
    };
    walk(room.puzzle);
    return out;
}

// A spot for the next switch: open floor you can walk to (in your pocket if you're shut in), off the
// door lanes, the portal, the puzzle and anything on the floor, as far from you as it can be
export function escapeSpot(room = Globals.roomData, pocket = false, avoid = []) {
    const W = Globals.canvas?.width || room.width || 800, H = Globals.canvas?.height || room.height || 600;
    const r = SIZE / 2 + 10, edge = 50, p = Globals.player || { x: W / 2, y: H / 2 };
    const all = reachMap(true), doors = pocket ? reachMap(false) : null;
    const solid = getObstacles().filter(o => o && !o.destroyed);
    const parts = puzzleBoxes(room);
    const hit = (b, x, y) => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h;
    const lanes = [[W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]];
    const ok = (x, y, strict) => {
        if (solid.some(o => hit(o, x, y)) || parts.some(b => hit(b, x, y))) return false;
        if (!canReach(x, y, 12, all)) return false;
        if (pocket && canReach(x, y, 12, doors)) return false;
        if (strict && (lanes.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 110) || (Math.abs(x - W / 2) < 90 && Math.abs(y - H / 2) < 90))) return false;
        return !avoid.some(a => a && Math.hypot(a.x - x, a.y - y) < SIZE * 2);
    };
    for (const strict of [true, false]) {
        const spots = [];
        for (let x = edge; x <= W - edge; x += 20) for (let y = edge; y <= H - edge; y += 20) if (ok(x, y, strict)) spots.push({ x, y });
        if (!spots.length) continue;
        const far = spots.filter(s => Math.hypot(s.x - p.x, s.y - p.y) >= FAR);
        const pool = far.length ? far : spots;
        return pool[Math.floor(Math.random() * pool.length)];
    }
    return { x: p.x, y: p.y }; // nowhere at all: under your feet
}

// --- The chain ---

export function startEscape(room = Globals.roomData, { pocket = false } = {}) {
    if (!canEscape(room, pocket)) return false;
    const unlock = !!Globals.isRoomLocked?.() && (!room.isBoss || !armed());
    const e = room._escape = { stage: 'chain', total: MIN + Math.floor(Math.random() * (MAX - MIN + 1)), i: 0, pocket, unlock, sw: null, runners: [] };
    next(room, e);
    SFX.doorUnlocked?.();
    emit(EVENTS.ESCAPE, { kind: 'start', room, pocket });
    return true;
}

function next(room, e) {
    const lock = (Globals.switches || []).find(s => s.action === 'lock');
    const spot = escapeSpot(room, e.pocket, [e.sw, lock]);
    e.sw = { x: spot.x, y: spot.y, size: SIZE, born: Date.now() };
}

function onIt(sw) {
    const p = Globals.player;
    return !!p && Math.hypot(p.x - sw.x, p.y - sw.y) < sw.size;
}

function finish(room, e) {
    e.stage = 'done';
    e.sw = null;
    SFX.roomUnlock?.();
    if (e.unlock) {
        room._escaped = true;
        if (puzzlePending(room) && room._pz?.unsolvable) escapePuzzle(room); // (one that can still be done waits for you)
        if (room._rush) room._rush.wave = rushWaves(room).length; // no more waves
        const going = stillStanding();
        const boss = going.some(en => en.type === 'boss');
        if (!room.isBoss) remember(going);
        sendOff(e, going);
        emit(EVENTS.ESCAPE, { kind: boss ? 'boss' : 'done', room, ran: going.length });
    }
    if (e.pocket) breakOut();
    if (!e.unlock) emit(EVENTS.ESCAPE, { kind: 'out', room });
}

const stillStanding = () => (Globals.enemies || []).filter(en => !en.isDead && !en.indestructible && en.type !== 'ghost' && en.type !== 'ghost_trophy');
const isTurret = en => en.speed === 0 || en.moveType === 'static' || en.moveType?.type === 'static';

// Everything still standing leaves the fight. Those that can walk to a door run off the nearest side. A turret
// can't move, and something stuck (on an island in the pits, walled in) can't get out: they power down where they
// stand and fizzle away. None of it is a kill: no drops, no kill stats, no trophy, the pacifist streak holds.
function sendOff(e, going) {
    if (!going.length) return;
    const W = Globals.canvas?.width || 800, H = Globals.canvas?.height || 600;
    let walk = null;
    const runners = going.map(en => {
        const base = { x: en.x, y: en.y, size: en.size || 20, color: en.color || '#c0392b', alpha: 1, v: 0, at: Date.now() };
        if (!isTurret(en)) {
            walk = walk || reachMap(false, true);
            if (canReach(en.x, en.y, Math.min(en.size || 20, 15), walk)) {
                const sides = [[en.x, -80], [en.x, H + 80], [-80, en.y], [W + 80, en.y]];
                const [tx, ty] = sides.sort((a, b) => Math.hypot(a[0] - en.x, a[1] - en.y) - Math.hypot(b[0] - en.x, b[1] - en.y))[0];
                return { ...base, tx, ty };
            }
        }
        return { ...base, fizzle: true, turret: isTurret(en) };
    });
    if (runners.some(r => r.fizzle)) SFX.powerDown?.();
    e.runners = [...(e.runners || []), ...runners];
    e.stuck = (e.stuck || 0) + runners.filter(r => r.fizzle).length;
    Globals.enemies = (Globals.enemies || []).filter(en => !going.includes(en));
    Globals.bullets = (Globals.bullets || []).filter(b => b.ownerType !== 'enemy');
}

// --- Deferred, not forgotten (Chris, 21 Dec): the ones that ran turn up in the boss room ---
// Armed (a gun or a bomb), they join the fight, angry. A pacifist gets an audience instead: they stand outside
// the room (in the window round it, where there's space; else at the room's edge), named once names are unlocked, and chant
// for the boss (bosses are the good guys). The Keeper: "they respect the run, foolish." They go when the boss does.
const RUNAWAY_MAX = 12;
const CHANT_MS = 3200;

function remember(going) {
    const ran = going.filter(en => !isTurret(en) && en.type !== 'boss' && en.type !== 'miniboss' && !en.partOf && !en.spawner);
    Globals.runaways = [...(Globals.runaways || []), ...ran.map(en => {
        const c = JSON.parse(JSON.stringify(en));
        ['isDead', 'frozen', 'freezeEnd', 'invulnerable', 'hitTimer', 'act', 'lastShot', 'isMinion', 'minionOf'].forEach(k => delete c[k]);
        c.hp = c.maxHp || c.hp;
        return c;
    })].slice(-RUNAWAY_MAX);
}

// Walking into the boss room (Enemies.js spawnEnemies): the runaways are back. Returns the ones that fight.
export function bringRunaways(room = Globals.roomData, freezeUntil = 0) {
    const list = Globals.runaways || [];
    if (!room?.isBoss || room.cleared || room.finale || !list.length) return [];
    Globals.runaways = [];
    const W = Globals.canvas?.width || 800, H = Globals.canvas?.height || 600;
    if (armed()) {
        emit(EVENTS.ESCAPE, { kind: 'returned', room, n: list.length });
        return list.map((c, i) => {
            // Round the walls, spread out, clear of the doors in the middle of each side
            const r = c.size || 20, side = i % 4, n = list.length;
            const k = (Math.floor(i / 4) + 1) / (Math.ceil(n / 4) + 1), off = k < 0.5 ? k * 0.8 : 0.2 + k * 0.8;
            const at = [{ x: W * off, y: 0 }, { x: W * (1 - off), y: H }, { x: 0, y: H * (1 - off) }, { x: W, y: H * off }][side];
            const x = Math.max(BOUNDARY_IN + r, Math.min(W - BOUNDARY_IN - r, at.x)), y = Math.max(BOUNDARY_IN + r, Math.min(H - BOUNDARY_IN - r, at.y));
            return { ...c, x, y, frozen: true, freezeEnd: freezeUntil, invulnerable: true, cameBack: true, alwaysAngry: true, mode: 'angry', angryUntil: Infinity };
        });
    }
    emit(EVENTS.ESCAPE, { kind: 'watching', room, n: list.length });
    room._watchers = list.map((c, i) => ({
        i, n: list.length, size: c.size || 20, color: c.color || '#c0392b', shape: c.shape || 'circle', alpha: 1,
        name: (c.lore?.displayName || c.displayName || c.name || c.type || '').toString(),
    }));
    room._chantAt = Date.now() + 1500;
    return [];
}
const BOUNDARY_IN = 22;

// What the crowd chants: the boss's name, and the run they respect
function chantsFor() {
    const boss = (Globals.enemies || []).find(en => en.type === 'boss' && !en.isDead);
    const name = (boss?.lore?.displayName || boss?.name || 'BOSS').split(/[\s,]+/).find(w => w.length > 2 && !/^the$/i.test(w)) || 'BOSS';
    const n = name.toUpperCase();
    return [`${n}! ${n}! ${n}!`, 'RESPECT THE RUN!', `${n}! ${n}!`, 'NO GUN! NO GUN!'];
}

// The audience: chanting together now and then, and off when the boss is gone
function updateWatchers(room) {
    const w = room?._watchers;
    if (!w?.length) return;
    const t = Date.now();
    const bossUp = (Globals.enemies || []).some(en => en.type === 'boss' && !en.isDead);
    if (!bossUp) {
        if (!room._watchersSad) { room._watchersSad = t; room._chant = { text: 'NOOO...', at: t }; }
        w.forEach(o => { o.alpha = Math.max(0, 1 - (t - room._watchersSad) / 1500); });
        if (w.every(o => o.alpha <= 0)) { room._watchers = []; room._chant = null; }
        return;
    }
    if (t >= (room._chantAt || 0)) {
        const list = chantsFor();
        room._chantN = ((room._chantN ?? -1) + 1) % list.length;
        room._chant = { text: list[room._chantN], at: t };
        room._chantAt = t + CHANT_MS + 1200;
    }
}
export const crowdChant = (room = Globals.roomData) => (room?._chant && Date.now() - room._chant.at < CHANT_MS) ? room._chant.text : null;

// Where each watcher stands, in window pixels if there's room outside the game (else null: inside the edge)
let crowdCvs = null;
function outsideSpots(w) {
    const c = Globals.canvas;
    if (!c?.getBoundingClientRect || typeof innerWidth !== 'number') return null;
    const vr = viewRect(c), scale = vr.width / (c.width || 1), room = 70;
    const sides = [
        { name: 'top', space: vr.top, place: k => ({ x: vr.left + vr.width * k, y: vr.top / 2 + 8 }) },
        { name: 'bottom', space: innerHeight - vr.bottom, place: k => ({ x: vr.left + vr.width * k, y: vr.bottom + (innerHeight - vr.bottom) / 2 - 4 }) },
        { name: 'left', space: vr.left, place: k => ({ x: vr.left / 2, y: vr.top + vr.height * k }) },
        { name: 'right', space: innerWidth - vr.right, place: k => ({ x: vr.right + (innerWidth - vr.right) / 2, y: vr.top + vr.height * k }) },
    ].filter(s => s.space >= room);
    if (!sides.length) return null;
    return w.map((o, i) => {
        const side = sides[i % sides.length], per = Math.ceil(w.length / sides.length), k = (Math.floor(i / sides.length) + 1) / (per + 1);
        return { ...side.place(k), r: Math.max(8, Math.min(side.space / 4, o.size * scale)), side: side.name };
    });
}

function crowdCanvas(show) {
    if (!crowdCvs && show) {
        crowdCvs = document.createElement('canvas');
        crowdCvs.id = 'crowd';
        crowdCvs.setAttribute('aria-hidden', 'true');
        Object.assign(crowdCvs.style, { position: 'fixed', inset: '0', width: '100vw', height: '100vh', zIndex: '-1', pointerEvents: 'none', border: 'none', boxShadow: 'none', background: 'none' });
        document.body.appendChild(crowdCvs);
    }
    if (crowdCvs) crowdCvs.style.display = show ? '' : 'none';
    return crowdCvs;
}

function drawOne(ctx, o, x, y, r, alpha, hop) {
    ctx.save();
    ctx.globalAlpha = 0.9 * alpha;
    ctx.fillStyle = o.color;
    ctx.beginPath();
    y -= hop;
    if (o.shape === 'square') ctx.rect(x - r, y - r, r * 2, r * 2);
    else if (o.shape === 'triangle') { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath(); }
    else ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // Eyes, looking in at the fight
    ctx.fillStyle = '#000';
    [-0.35, 0.35].forEach(d => { ctx.beginPath(); ctx.arc(x + d * r, y - r * 0.1, Math.max(1.5, r * 0.15), 0, Math.PI * 2); ctx.fill(); });
    // Its name (once names are unlocked, as for every enemy)
    if (o.name && Globals.gameData?.showEnemyName) {
        ctx.font = `${Math.max(7, Math.round(r * 0.45))}px 'Press Start 2P'`;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#f1c40f';
        ctx.fillText(o.name.toUpperCase(), x, y + r + Math.max(9, r * 0.6));
    }
    ctx.restore();
}

export function drawWatchers(ctx, room = Globals.roomData) {
    const w = room?._watchers;
    const spots = w?.length ? outsideSpots(w) : null;
    const cc = crowdCanvas(!!spots);
    if (cc) { const c2 = cc.getContext('2d'); c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, cc.width, cc.height); }
    if (!w?.length) return;
    const t = Date.now(), chant = crowdChant(room), beat = chant ? Math.abs(Math.sin((t - room._chant.at) / 1000 * Math.PI * 2.5)) : 0;
    if (spots) {
        // Outside the room, on the full-window layer behind the game
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cc.width !== Math.round(innerWidth * dpr) || cc.height !== Math.round(innerHeight * dpr)) { cc.width = Math.round(innerWidth * dpr); cc.height = Math.round(innerHeight * dpr); }
        const c2 = cc.getContext('2d');
        c2.setTransform(dpr, 0, 0, dpr, 0, 0);
        w.forEach((o, i) => drawOne(c2, o, spots[i].x, spots[i].y, spots[i].r, o.alpha, beat * spots[i].r * 0.5));
        if (chant) {
            // The chant, once over each side's crowd
            const seen = new Set();
            c2.save();
            c2.textAlign = 'center';
            c2.fillStyle = '#fff';
            spots.forEach(s => {
                if (seen.has(s.side)) return; seen.add(s.side);
                const mine = spots.filter(p => p.side === s.side);
                const x = mine.reduce((a, p) => a + p.x, 0) / mine.length, y = Math.min(...mine.map(p => p.y - p.r)) - 10;
                c2.font = `${Math.max(9, Math.round(s.r * 0.6))}px 'Press Start 2P'`;
                c2.globalAlpha = w[0].alpha;
                c2.fillText(chant, Math.max(80, Math.min(innerWidth - 80, x)), Math.max(14, y));
            });
            c2.restore();
        }
        return;
    }
    // No room outside: at the edge of the room, half in the wall
    const W = Globals.canvas.width, H = Globals.canvas.height;
    w.forEach((o, i) => {
        const r = o.size, side = i % 4, k = (Math.floor(i / 4) + 1) / (Math.ceil(w.length / 4) + 1), off = k < 0.5 ? k * 0.8 : 0.2 + k * 0.8;
        const at = [{ x: W * off, y: r * 0.4 }, { x: W * (1 - off), y: H - r * 0.4 }, { x: r * 0.4, y: H * (1 - off) }, { x: W - r * 0.4, y: H * off }][side];
        drawOne(ctx, o, at.x, at.y, r, o.alpha, beat * 5);
    });
    if (chant) {
        ctx.save();
        ctx.font = "16px 'Press Start 2P'";
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.globalAlpha = w[0].alpha;
        ctx.fillText(chant, W / 2, 60);
        ctx.restore();
    }
}

// Each frame (from updateSwitches)
export function updateEscape(room = Globals.roomData) {
    updateWatchers(room);
    const e = stateOf(room);
    if (!e) return;
    // Beaten the normal way while the chain was running (the enemies killed, the puzzle solved): the chain goes,
    // and it's an ordinary clear (its drops and streaks, Rooms.js)
    if (e.stage === 'chain' && room.cleared && !e.pocket) { e.stage = 'cancelled'; e.sw = null; return; }
    if (e.stage === 'chain' && e.sw && !ghostLocked() && Date.now() - e.sw.born >= READY_MS && onIt(e.sw)) {
        e.i++;
        SFX.doorUnlocked?.();
        if (e.i >= e.total) finish(room, e); else next(room, e);
    }
    // Anything that turns up after the room was escaped (a late spawn) leaves the same way
    if (e.stage === 'done' && room._escaped) sendOff(e, stillStanding());
    // The runners
    const t = Date.now();
    e.runners = (e.runners || []).filter(r => {
        if (r.fizzle) { r.alpha = Math.max(0, 1 - (t - r.at) / FIZZLE_MS); return r.alpha > 0; }
        r.v = Math.min(14, r.v + 0.6);
        const dx = r.tx - r.x, dy = r.ty - r.y, d = Math.hypot(dx, dy) || 1;
        r.x += dx / d * r.v; r.y += dy / d * r.v;
        r.alpha = Math.max(0, 1 - (t - r.at) / RUN_MS);
        return r.alpha > 0 && d > 10;
    });
}

// A switch in the chain: up and amber (no counter: you don't know how many are left)
export function drawEscape(ctx, room = Globals.roomData) {
    drawWatchers(ctx, room);
    const e = stateOf(room);
    if (!e) return;
    if (e.stage === 'chain' && e.sw && !ghostLocked()) {
        const { x, y, size } = e.sw, pulse = 0.5 + 0.5 * Math.sin(Date.now() / 160);
        const pop = Math.min(1, (Date.now() - e.sw.born) / 200); // it pops up
        const s = size * (0.5 + 0.5 * pop);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x - s / 2 + 3, y - s / 2 + 3, s, s);
        ctx.shadowColor = '#f1c40f';
        ctx.shadowBlur = 8 + 10 * pulse;
        ctx.fillStyle = '#e6a817';
        ctx.fillRect(x - s / 2, y - s / 2 - 4, s, s);
        ctx.shadowBlur = 0;
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.35)';
        ctx.strokeRect(x - s / 2, y - s / 2 - 4, s, s);
        ctx.restore();
    }
    (e.runners || []).forEach(r => {
        ctx.save();
        ctx.globalAlpha = r.alpha;
        ctx.fillStyle = r.color;
        ctx.beginPath();
        if (r.fizzle) {
            // Powering down: it greys, shrinks and flickers out where it stands
            const k = r.alpha;
            ctx.globalAlpha = k * (0.6 + 0.4 * Math.sin(Date.now() / 30));
            ctx.fillStyle = k > 0.5 ? r.color : '#7f8c8d';
            ctx.arc(r.x, r.y, r.size * (0.4 + 0.6 * k), 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = '#ecf0f1';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(r.x - r.size * k, r.y); ctx.lineTo(r.x + r.size * k, r.y); // (the screen-off line)
            ctx.stroke();
        } else {
            ctx.arc(r.x, r.y, r.size, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    });
}

// The switch comes to you: shut in by crates (pocket), or a fight out of reach. The Keeper won't help.
export function bringSwitch(room = Globals.roomData, pocket = false) {
    if (!room || stateOf(room) || ghostLocked() || room.finale) return false;
    let s = (Globals.switches || []).find(sw => sw.action === 'lock');
    if (!s) {
        s = { action: 'lock', locked: false, state: 'idle', cooldown: 0, isPressed: false, name: 'LOCK', size: SIZE };
        Globals.switches.push(s);
    }
    const spot = escapeSpot(room, pocket, []);
    Object.assign(s, { x: spot.x, y: spot.y, pocket, brought: Date.now() });
    room._switchBrought = true;
    emit(EVENTS.ESCAPE, { kind: 'beyond', room, pocket });
    return true;
}

// Shut in with no bomb, or a fight you can't reach: Puzzles.js / Gift.js ask for the switch
on(EVENTS.ESCAPE, ({ kind, pocket }) => { if (kind === 'offer') bringSwitch(Globals.roomData, !!pocket); });
