// Puzzles.js - puzzle rooms, after Zelda and Isaac. A room with a "puzzle" keeps its doors shut until the
// puzzle is done, and it stays done for the rest of the level (come back and the doors are open).
// Nothing in a puzzle can hurt you, so the Keeper hates them (see Narrator.js).
//
// A puzzle is made of parts. Every part the room has must be done (pads all at once, the others for good):
//   "pads":      [{ x, y, size, heavy, mirror }] weight pads: each must have something on it at the same time.
//                Anything can hold one down (you, a block, an enemy) except: "heavy" ones only a block is
//                heavy enough for, and "mirror" ones only your reflection can press (a "modifier": "mirror" room).
//   "blocks":    [{ x, y, size }]  push blocks (x/y is the middle). Walk into one to push it. They stop on a pad,
//                and drop into a pit and fill it. They go back where they started when you come back in.
//   "reset":     { x, y }          a plate that puts the blocks back, for a block stuck in a corner
//   "conveyors": [{ x, y, w, h, dir, speed }] belts (x/y top-left) that carry you, blocks, enemies and pickups
//                "up" / "down" / "left" / "right"
//   "sequence":  { switches: [{ x, y }], shootable, hidden, timeLimit } hit them in order (1, 2, 3...). A wrong
//                one turns them all off. "hidden": the numbers show once at the start, then you remember them.
//                "shootable": a shot hits one too. "timeLimit": ms from the first hit to the last.
//   "simon":     { x, y, rounds: [3, 4, 5] } four coloured pads around x/y play a tune; step on them in the same
//                order. Each round adds to the tune.
//   "targets":   [{ x, y, size, move: { dx, dy, speed } }] shoot them all. "keepLit" (ms, on the puzzle): a lit
//                target goes out again after that long, so they have to be lit together. Shooting a lit (yellow)
//                target again starts its time again. With the puzzle timer unlock, each lit one shows what it has left.
//                "explode": true (on a target, or "explodeTargets" on the puzzle): it blows up when shot. The blast
//                (radius "blast", 110) hurts enemies, hurts you if you're too close, and sets off the targets near it.
//   "crane":     { x, y, w, h, control: { x, y }, prizes } a claw machine (x/y top-left of the cabinet). Stand on the
//                control pad: you steer the claw and Space drops it. Get the gold ball into the chute. The others pay out.
//   "tiles":     { x, y, cols, rows, size, gap, presses } lights out: stepping on a tile flips it and the ones next
//                to it. Light them all. ("presses": how many random flips it starts from, so it can always be done.)
//   "bombSwitches": { switches: [{ x, y, prize }], itemChance, bonusChance } a bonus, not part of the puzzle (the
//                doors don't wait for them): cracked switches only a bomb blast sets off, before or after it's solved.
//                Each is a chance at an item from the pool ("bonusChance", 0.35; shards otherwise). One hidden behind
//                crates or a wall ("prize": true) pays out "itemChance" of the time (1 if not set).
//   "timeLimit": (ms, on the puzzle) makes it a challenge: the clock starts when the room wakes up. Beat it and
//                something from the pool drops; run out of time and the doors open anyway, with nothing for you.
//   "hint":      a line shown at the top of the room until it is done
// Enemies can be in a puzzle room too: they have to die and the puzzle has to be done (killing them never solves
// it). The speedy goal covers both.
import { hasGun } from './Armed.js';
import { Globals } from './Globals.js';
import { SFX } from './Audio.js';
import { log, spawnFloatingText, showBanner, keyText } from './Utils.js';
import { emit, on, EVENTS } from './Events.js';
import { obstacleAt, reachMap, canReach, blastObstacles, freeSpot, isBlocked } from './Obstacles.js';
import { BOUNDARY } from './Constants.js';
import { isMirroring, mirrorOf } from './ModifierEffects.js';
import { speedGoalFor } from './Rewards.js';
import { enemyEntries, rushPending } from './RushWaves.js';
import { dropPool, pickDrop, spawnCurrencyShard } from './Pickups.js';
import { moveVector } from './RoomModifiers.js';
import { Save, getUnlockedIds } from './Storage.js';
import { bombId } from './Persistence.js';

const SIMON = [
    { colour: '#e74c3c', lit: '#ff9b8f', note: 330 },
    { colour: '#27ae60', lit: '#8ff0b5', note: 392 },
    { colour: '#2980b9', lit: '#9fd3ff', note: 494 },
    { colour: '#f1c40f', lit: '#fff3a0', note: 587 },
];
const PAD = 50, SWITCH = 44, TILE = 60;
const STUCK_MS = 75000; // the Keeper sighs if a puzzle takes this long
const PACIFIST_MS = 3500; // no gun in a shooting puzzle: the doors open after this long
const BLAST = 110, BLAST_DAMAGE = 5, CHAIN_MS = 140; // exploding targets

let current = null; // the room the puzzle state below belongs to

export const puzzleOf = (room = Globals.roomData) => (room && room.puzzle) || null;

// Is there a puzzle in this room still to be done? (It keeps the doors shut, and the ghost away.)
export function puzzlePending(room = Globals.roomData) {
    return !!puzzleOf(room) && !room._pz?.solved;
}

const blocks = (room = Globals.roomData) => (room.obstacles || []).filter(o => o && o.type === 'block' && !o.destroyed);
const now = () => Date.now();
const inBox = (x, y, cx, cy, half) => Math.abs(x - cx) <= half && Math.abs(y - cy) <= half;
const burst = (x, y, colour, n = 16, power = 5) => {
    for (let i = 0; i < n; i++) Globals.particles?.push({ x, y, vx: (Math.random() - 0.5) * power, vy: (Math.random() - 0.5) * power, life: 1, maxLife: 0.6, size: 2 + Math.random() * 3, color: colour });
};
// The tone of a puzzle: notes for good, a buzz for wrong, a run for done
const tone = (f, len = 0.12, type = 'triangle', vol = 0.12) => SFX.tone?.(f, type, len, vol);
const wrong = () => { SFX.puzzleWrong ? SFX.puzzleWrong() : SFX.cantDoIt?.(); };

// --- Setting up ---

// How long a speedy solve of this puzzle takes ("speedGoal" on the puzzle, or from the room's hardness)
const puzzleGoal = room => room.puzzle?.speedGoal || (Globals.gameData?.puzzleSpeedGoal?.base ?? 10000) + (Globals.gameData?.puzzleSpeedGoal?.perHardness ?? 6000) * (room.hardness || 3);

// --- Harder the next time (Chris, 20 Dec): solve a puzzle and, if the same one comes up again this run, it's harder ---
const solvedThisRun = {}; // puzzle room id -> times solved this run
// Kept across levels (RUN_STARTED fires on every level, so it can't be that): cleared on a new run or a fresh restart
export const resetPuzzleRun = () => Object.keys(solvedThisRun).forEach(k => delete solvedThisRun[k]);
on(EVENTS.NEW_RUN, resetPuzzleRun);
const puzzleId = room => room.templateId || room.name || '';
export const timesSolvedThisRun = room => solvedThisRun[puzzleId(room)] || 0;

// Tier 1, 2, ...: longer tunes, more flips, faster targets that stay lit for less, a tighter clock, more balls
function harder(P, tier) {
    const k = Math.pow(0.85, tier);
    if (P.timeLimit) P.timeLimit = Math.max(Math.round(P.timeLimit * 0.6), Math.round(P.timeLimit * k));
    if (P.keepLit) P.keepLit = Math.max(5000, Math.round(P.keepLit * k));
    (P.targets || []).forEach(tg => { if (tg.move) tg.move = { ...tg.move, speed: (tg.move.speed || 1) * (1 + 0.25 * tier) }; });
    if (P.simon) P.simon = { ...P.simon, rounds: (P.simon.rounds || [3, 4, 5]).map(n => n + tier) };
    if (P.tiles) P.tiles = { ...P.tiles, presses: (P.tiles.presses || 3) + 2 * tier };
    if (P.sequence) P.sequence = { ...P.sequence, hidden: true, shootable: P.sequence.shootable };
    if (P.crane) P.crane = { ...P.crane, prizes: (P.crane.prizes || 6) + 2 * tier };
    if (P.hint) P.hint = `${P.hint} (AGAIN. HARDER.)`;
}

// The first time the room is seen: its blocks join its obstacles, and each part gets its state
function setup(room) {
    const tier = timesSolvedThisRun(room);
    if (tier > 0) { // its own copy, so the room template stays as it was
        room.puzzle = JSON.parse(JSON.stringify(room.puzzle));
        harder(room.puzzle, tier);
        room._pzTier = tier;
        emit(EVENTS.PUZZLE, { kind: 'again', room });
    }
    const P = room.puzzle, s = room._pz = { solved: false, mistakes: 0 };
    room.obstacles = room.obstacles || [];
    (P.blocks || []).forEach((b, i) => {
        const size = b.size || PAD;
        const home = { x: b.x - size / 2, y: b.y - size / 2 };
        room.obstacles.push({ type: 'block', x: home.x, y: home.y, w: size, h: size, home, id: i });
    });
    if (P.crane) {
        const c = P.crane;
        room.obstacles.push({ type: 'cabinet', x: c.x, y: c.y, w: c.w, h: c.h });
        s.crane = setupCrane(c);
    }
    if (P.tiles) s.tiles = setupTiles(P.tiles);
    if (P.sequence) s.next = 0;
    if (P.simon) s.simon = { round: 0, tune: [], phase: 'wait', at: 0 };
    if (P.targets) s.lit = P.targets.map(() => 0);
    if (P.bombSwitches) s.bombed = (P.bombSwitches.switches || []).map(() => false);
    s.done = {};
    // The speedy timer works here too: with enemies it's theirs plus the puzzle's (see updatePuzzles); with none,
    // the puzzle itself has a speed goal ("speedGoal" on the puzzle, or worked out from the room's hardness)
    if (!(room.speedGoal > 0) && !(room._speedGoal > 0) && !enemyEntries(room).some(e => (e.count ?? 1) > 0)) {
        room._speedGoal = puzzleGoal(room);
    }
    log('Puzzle room set up:', Object.keys(P).join(', '));
}

// Coming (back) into a room with an unsolved puzzle: blocks go home, half-done things start again
function enter(room) {
    const P = room.puzzle, s = room._pz;
    if (s.solved) return;
    resetBlocks(room, false);
    s.next = 0; s.firstHit = 0;
    if (s.simon) Object.assign(s.simon, { round: 0, tune: [], phase: 'wait', at: now() });
    if (s.lit) s.lit = s.lit.map(() => 0);
    s.booms = []; s.fuses = [];
    s.enteredAt = now();
    s.stuckSaid = false;
    s.reveal = P.sequence?.hidden ? Math.max(now(), Globals.roomFreezeUntil || 0) : 0; // (once the room wakes up)
    if (s.crane) Object.assign(s.crane, { state: 'idle', armed: false, held: null, z: 0 });
}

function resetBlocks(room, loud = true) {
    let moved = false;
    (room.obstacles || []).forEach(o => {
        if (o.type === 'block' && o.home) {
            if (o.x !== o.home.x || o.y !== o.home.y || o.destroyed) moved = true;
            Object.assign(o, { x: o.home.x, y: o.home.y, destroyed: false, stickUntil: 0 });
        }
        if (o.type === 'pit' && o.filledBy !== undefined) { o.destroyed = false; delete o.filledBy; }
    });
    if (loud && moved) {
        SFX.squeezeOut?.(0.06);
        blocks(room).forEach(b => burst(b.x + b.w / 2, b.y + b.h / 2, '#9fb3c8', 10));
    }
}

// --- Blocks ---

// Is there room for a block at (x, y)? Walls, crates, spikes, other blocks and the room's edges stop it.
// A pit doesn't: the block drops in (see fillPits).
function blockFits(b, x, y) {
    const W = Globals.canvas.width, H = Globals.canvas.height;
    if (x < BOUNDARY || y < BOUNDARY || x + b.w > W - BOUNDARY || y + b.h > H - BOUNDARY) return false;
    return !(Globals.roomData.obstacles || []).some(o => o && o !== b && !o.destroyed && o.type !== 'pit' &&
        x < o.x + o.w && x + b.w > o.x && y < o.y + o.h && y + b.h > o.y);
}

// A block over a pit (most of it) drops in and fills it: the pit is floor from then on
function fillPits(b) {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const pit = (Globals.roomData.obstacles || []).find(o => o && o.type === 'pit' && !o.destroyed &&
        cx > o.x && cx < o.x + o.w && cy > o.y && cy < o.y + o.h);
    if (!pit) return;
    b.destroyed = true;
    pit.destroyed = true;
    pit.filledBy = b.id;
    SFX.explode?.(0.08);
    burst(cx, cy, '#6b5644', 22, 6);
    spawnFloatingText(cx, cy - 30, 'filled.', '#bbb');
}

// Slide a block, if it fits. Returns true if it moved.
function slideBlock(b, dx, dy) {
    if (!dx && !dy) return false;
    if (!blockFits(b, b.x + dx, b.y + dy)) return false;
    b.x += dx; b.y += dy;
    fillPits(b);
    return true;
}

// The player walked into a block: it moves half as fast as you (it's heavy), along the way you are going.
// On a pad it settles in the middle and holds still for a moment, with a clunk.
export function pushBlock(b, dx, dy) {
    if (!b || b.type !== 'block') return false;
    if (b.stickUntil && now() < b.stickUntil) return false;
    const moved = slideBlock(b, dx * 0.5, dy * 0.5);
    if (moved) settleOnPad(b);
    return moved;
}

function settleOnPad(b) {
    const pads = puzzleOf()?.pads || [];
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const pad = pads.find(p => !p.mirror && inBox(cx, cy, p.x, p.y, 10));
    if (!pad || b.on === pad) { if (!pad) b.on = null; return; }
    if (!blockFits(b, pad.x - b.w / 2, pad.y - b.h / 2)) return;
    b.x = pad.x - b.w / 2; b.y = pad.y - b.h / 2;
    b.on = pad;
    b.stickUntil = now() + 450;
    SFX.roomLock?.(0.08);
}

// --- Weight pads ---

// What is holding the pad down, if anything: 'block', 'you', 'mirror', 'enemy' or null
function weightOn(pad) {
    const half = (pad.size || PAD) / 2, p = Globals.player;
    if (pad.mirror) {
        if (!isMirroring() || !p) return null;
        const m = mirrorOf(p);
        return inBox(m.x, m.y, pad.x, pad.y, half) ? 'mirror' : null;
    }
    if (blocks().some(b => inBox(b.x + b.w / 2, b.y + b.h / 2, pad.x, pad.y, half + 4))) return 'block';
    if (pad.heavy) return null;
    if (p && inBox(p.x, p.y, pad.x, pad.y, half)) return 'you';
    if (p && isMirroring()) { const m = mirrorOf(p); if (inBox(m.x, m.y, pad.x, pad.y, half)) return 'mirror'; } // your mirror copy weighs as much as you
    const heavyEnough = e => !e.isDead && !e.flying && !e.isStatDisplay && e.type !== 'ghost' && e.type !== 'ghost_trophy';
    if ((Globals.enemies || []).some(e => heavyEnough(e) && inBox(e.x, e.y, pad.x, pad.y, half))) return 'enemy';
    return null;
}

function updatePads(P, s) {
    s.padWeight = P.pads.map(weightOn);
    const down = s.padWeight.filter(Boolean).length;
    if (down > (s.padsDown || 0)) tone(300 + down * 80, 0.1, 'square', 0.08);
    s.padsDown = down;
    if (down === P.pads.length) s.done.pads = true;
}

// --- Conveyors ---

const BELT = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function updateConveyors(P) {
    const p = Globals.player;
    P.conveyors.forEach(c => {
        const [ux, uy] = BELT[c.dir] || BELT.right, v = c.speed ?? 1.6;
        const on = (x, y, r = 0) => x > c.x - r && x < c.x + c.w + r && y > c.y - r && y < c.y + c.h + r;
        // You ride it as soon as you are half on it
        if (p && on(p.x, p.y, (p.size || 15) * 0.5) && !onControls()) {
            const nx = p.x + ux * v, ny = p.y + uy * v, r = p.size || 15;
            const W = Globals.canvas.width, H = Globals.canvas.height;
            if (!obstacleAt(nx, ny, r, 'player') && nx > BOUNDARY + r && nx < W - BOUNDARY - r && ny > BOUNDARY + r && ny < H - BOUNDARY - r) { p.x = nx; p.y = ny; }
        }
        blocks().forEach(b => { if (on(b.x + b.w / 2, b.y + b.h / 2) && slideBlock(b, ux * v, uy * v)) settleOnPad(b); });
        (Globals.enemies || []).forEach(e => {
            if (e.isDead || e.flying || e.spawner || e.isBoss || e.type === 'ghost' || e.type === 'ghost_trophy' || !on(e.x, e.y, (e.size || 15) * 0.5)) return;
            const nx = e.x + ux * v, ny = e.y + uy * v;
            if (!obstacleAt(nx, ny, e.size || 15, 'player')) { e.x = nx; e.y = ny; } // (walls stop them; pushOut keeps them off the rest)
        });
        (Globals.bombs || []).forEach(b => { if (!b.exploding && on(b.x, b.y, (b.baseR || 15) * 0.5) && !obstacleAt(b.x + ux * v, b.y + uy * v, b.baseR || 15, 'player')) { b.x += ux * v; b.y += uy * v; } });
        (Globals.groundItems || []).forEach(it => { if (on(it.x, it.y)) { it.x += ux * v; it.y += uy * v; } });
    });
}

// --- Switches in order ---

// You, and your mirror copy in a mirror room: both of you step on Simon pads and tiles
const feet = p => [p, p && isMirroring() ? mirrorOf(p) : null];

function updateSequence(P, s) {
    const seq = P.sequence, list = seq.switches || [], p = Globals.player, t = now();
    if (s.next >= list.length) { s.done.sequence = true; return; }
    if (seq.timeLimit && s.next > 0 && t - s.firstHit > seq.timeLimit) {
        s.next = 0;
        wrong();
        spawnFloatingText(p.x, p.y - 40, 'too slow.', '#e74c3c');
        s.flashWrong = t;
        return;
    }
    list.forEach((sw, i) => {
        const size = sw.size || SWITCH;
        const m = p && isMirroring() ? mirrorOf(p) : null; // (your mirror copy steps on them too)
        const stood = p && (Math.hypot(p.x - sw.x, p.y - sw.y) < size * 0.6 || (m && Math.hypot(m.x - sw.x, m.y - sw.y) < size * 0.6));
        let shot = null;
        if (seq.shootable) {
            shot = (Globals.bullets || []).find(b => b.ownerType === 'player' && !b.markedForDeletion && Math.hypot(b.x - sw.x, b.y - sw.y) < size / 2 + (b.size || 5));
            if (shot) shot.markedForDeletion = true;
        }
        const hit = (stood && !sw._on) || shot;
        sw._on = stood;
        if (!hit || i < s.next) return;
        if (i === s.next) {
            if (s.next === 0) s.firstHit = t;
            s.next++;
            tone(440 * Math.pow(2, s.next / 6), 0.14);
            burst(sw.x, sw.y, '#f39c12', 10);
            if (s.next >= list.length) s.done.sequence = true;
        } else {
            s.next = 0;
            s.mistakes++;
            s.flashWrong = t;
            wrong();
            spawnFloatingText(sw.x, sw.y - 34, 'wrong.', '#e74c3c');
            if (seq.hidden) s.reveal = t + 500; // they show you the order again
            if (s.mistakes % 3 === 0) emit(EVENTS.PUZZLE, { kind: 'wrong', room: Globals.roomData });
        }
    });
}

// --- Simon says ---

const simonPads = cfg => {
    const size = cfg.size || 70, gap = size / 2 + 10;
    return [[-gap, -gap], [gap, -gap], [gap, gap], [-gap, gap]].map(([dx, dy], i) => ({ x: cfg.x + dx, y: cfg.y + dy, size, ...SIMON[i] }));
};

function updateSimon(P, s) {
    const cfg = P.simon, sm = s.simon, rounds = cfg.rounds || [3, 4, 5], pads = simonPads(cfg), t = now(), p = Globals.player;
    const STEP = cfg.stepMs || 520;
    if (sm.round >= rounds.length) { s.done.simon = true; return; }
    if (t < (Globals.roomFreezeUntil || 0)) { sm.at = t; return; }
    // Which pad you (and your mirror copy) are on (only a step onto one counts)
    let steps = feet(p).map((f, k) => {
        const key = k ? 'onMirror' : 'on';
        const onPad = f ? pads.findIndex(pd => inBox(f.x, f.y, pd.x, pd.y, pd.size / 2)) : -1;
        const stepped = onPad >= 0 && onPad !== sm[key] ? onPad : -1;
        sm[key] = onPad;
        return stepped;
    });
    // A board in the middle of the room puts your copy on the opposite pad as you step: then only your step counts
    if (steps[0] >= 0) steps.length = 1;
    steps = steps.filter(i => i >= 0);

    if (sm.phase === 'wait' && t - sm.at > 900) {
        while (sm.tune.length < rounds[sm.round]) sm.tune.push(Math.floor(Math.random() * 4));
        Object.assign(sm, { phase: 'show', at: t, shown: -1 });
    }
    if (sm.phase === 'show') {
        const n = Math.floor((t - sm.at) / STEP);
        const lit = (t - sm.at) % STEP < STEP * 0.65 ? n : -1;
        if (n >= sm.tune.length) { Object.assign(sm, { phase: 'input', idx: 0, lit: -1 }); return; }
        sm.lit = lit >= 0 ? sm.tune[lit] : -1;
        if (lit >= 0 && lit !== sm.shown) { sm.shown = lit; tone(SIMON[sm.tune[lit]].note, STEP / 1000 * 0.6); }
        return;
    }
    if (sm.phase === 'input') {
        if (sm.lit >= 0 && t - sm.litAt > 250) sm.lit = -1;
        for (const stepped of steps) if (simonStep(cfg, sm, s, stepped, rounds, pads, t) === 'stop') return;
    }
}

// One step onto a Simon pad while you are playing the tune back
function simonStep(cfg, sm, s, stepped, rounds, pads, t) {
    if (sm.phase !== 'input') return 'stop';
    sm.lit = stepped; sm.litAt = t;
    if (stepped === sm.tune[sm.idx]) {
        tone(SIMON[stepped].note, 0.25);
        if (++sm.idx >= sm.tune.length) {
            sm.round++;
            burst(cfg.x, cfg.y, '#fff', 20);
            if (sm.round >= rounds.length) { s.done.simon = true; return 'stop'; }
            spawnFloatingText(cfg.x, cfg.y - pads[0].size * 1.4, `${sm.round}/${rounds.length}`, '#fff');
            Object.assign(sm, { phase: 'wait', at: t });
            return 'stop';
        }
    } else {
        wrong();
        s.mistakes++;
        s.flashWrong = t;
        spawnFloatingText(cfg.x, cfg.y - pads[0].size * 1.4, 'wrong. listen.', '#e74c3c');
        if (s.mistakes % 3 === 0) emit(EVENTS.PUZZLE, { kind: 'wrong', room: Globals.roomData });
        Object.assign(sm, { phase: 'wait', at: t + 500 }); // the same tune again
        return 'stop';
    }
}

// --- Target practice ---

function targetAt(tg, t = now()) {
    const m = tg.move;
    if (!m) return { x: tg.x, y: tg.y };
    const k = Math.sin((t / 1000) * (m.speed || 1) + (m.phase || 0));
    return { x: tg.x + (m.dx || 0) * k, y: tg.y + (m.dy || 0) * k };
}

const explodes = (P, tg) => !!(tg.explode ?? P.explodeTargets);

function updateTargets(P, s) {
    const t = now(), keep = P.keepLit || 0;
    s.booms = s.booms || []; s.fuses = s.fuses || [];
    // Targets set off by a blast go up a moment later, so a chain ripples
    const due = s.fuses.filter(f => t >= f.at);
    s.fuses = s.fuses.filter(f => t < f.at); // (before they go up: each can light new fuses)
    due.forEach(f => { if (!s.lit[f.i]) blowTarget(P, s, f.i, t); });
    s.booms = s.booms.filter(b => t - b.at < 450);
    P.targets.forEach((tg, i) => {
        const boom = explodes(P, tg);
        if (keep && !boom && s.lit[i] && t - s.lit[i] > keep) { s.lit[i] = 0; tone(200, 0.15, 'sine', 0.06); }
        if (boom && s.lit[i]) return; // already blown up
        const at = targetAt(tg, t), r = (tg.size || 36) / 2;
        const shot = (Globals.bullets || []).find(b => b.ownerType === 'player' && !b.markedForDeletion && Math.hypot(b.x - at.x, b.y - at.y) < r + (b.size || 5));
        if (!shot) return;
        shot.markedForDeletion = true;
        if (boom) { blowTarget(P, s, i, t); return; }
        if (!s.lit[i]) { tone(660 + 60 * s.lit.filter(Boolean).length, 0.1, 'square', 0.08); burst(at.x, at.y, '#f1c40f', 12); }
        else { tone(880, 0.06, 'square', 0.05); burst(at.x, at.y, '#fff9d6', 6, 3); } // topped up: its time starts again
        s.lit[i] = t;
    });
    if (s.lit.every(Boolean)) s.done.targets = true;
}

// An exploding target goes up: it counts as hit, hurts what's near, and lights the fuse of the targets near it
function blowTarget(P, s, i, t) {
    const tg = P.targets[i], at = targetAt(tg, t), radius = tg.blast || P.blast || BLAST;
    s.lit[i] = t;
    s.booms.push({ x: at.x, y: at.y, r: radius, at: t });
    SFX.explode?.(0.2);
    burst(at.x, at.y, '#e67e22', 26, 9);
    burst(at.x, at.y, '#f1c40f', 14, 6);
    const p = Globals.player;
    if (p && Math.hypot(p.x - at.x, p.y - at.y) - (p.size || 0) < radius) Globals.takeDamage?.(1);
    (Globals.enemies || []).forEach(en => {
        if (en.isDead || en.isStatDisplay || en.onShow || en.indestructible) return;
        if (Math.hypot(en.x - at.x, en.y - at.y) - (en.size || 15) >= radius) return;
        en.hp -= tg.damage || P.blastDamage || BLAST_DAMAGE;
        en.hitTimer = 10;
        if (en.hp <= 0 && en.type !== 'boss' && en.type !== 'miniboss') { en.isDead = true; en.deathTimer = 30; }
    });
    blastPuzzle(at.x, at.y, radius); // bomb switches too
    P.targets.forEach((other, j) => {
        if (j === i || s.lit[j] || !explodes(P, other) || s.fuses.some(f => f.i === j)) return;
        const o = targetAt(other, t);
        if (Math.hypot(o.x - at.x, o.y - at.y) < radius) s.fuses.push({ i: j, at: t + CHAIN_MS });
    });
}

// The puzzle timer unlock (or showPuzzleTimer in game.json) also puts a countdown over each lit target
const puzzleTimerOn = () => Globals.gameData?.showPuzzleTimer == true || getUnlockedIds().includes('puzzletimer');

// --- Lights out ---

function setupTiles(cfg) {
    const n = (cfg.cols || 3) * (cfg.rows || 3);
    for (let tries = 0; tries < 50; tries++) {
        const on = new Array(n).fill(true);
        const picks = new Set();
        while (picks.size < Math.min(n, cfg.presses || 3)) picks.add(Math.floor(Math.random() * n));
        picks.forEach(i => flipTile(cfg, on, i));
        if (on.some(v => !v)) return { on, stand: -1 };
    }
    return { on: new Array(n).fill(false), stand: -1 };
}

const tileBox = (cfg, i) => {
    const size = cfg.size || TILE, gap = cfg.gap ?? 24, cols = cfg.cols || 3;
    const c = i % cols, r = Math.floor(i / cols);
    return { x: cfg.x + c * (size + gap), y: cfg.y + r * (size + gap), size };
};

function flipTile(cfg, on, i) {
    const cols = cfg.cols || 3, rows = cfg.rows || 3, c = i % cols, r = Math.floor(i / cols);
    [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dc, dr]) => {
        const nc = c + dc, nr = r + dr;
        if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) on[nr * cols + nc] = !on[nr * cols + nc];
    });
}

function updateTiles(P, s) {
    const cfg = P.tiles, st = s.tiles;
    // (a board in the middle puts your copy on the opposite tile as you step: then only your step counts)
    const youStepped = tileStep(cfg, st, Globals.player, '');
    const m = feet(Globals.player)[1];
    tileStep(cfg, st, m, 'mirror', youStepped);
    if (st.on.every(Boolean)) s.done.tiles = true;
}

// You (or your mirror copy, with its own "standing on" memory) on the tiles
function tileStep(cfg, st, p, who, ignore = false) {
    const standKey = 'stand' + who, lastKey = 'lastAt' + who;
    const stand = p ? st.on.findIndex((_, i) => { const b = tileBox(cfg, i); return p.x > b.x && p.x < b.x + b.size && p.y > b.y && p.y < b.y + b.size; }) : -1;
    const stepped = stand >= 0 && stand !== st[standKey];
    if (stepped) st['ignored' + who] = ignore ? stand : -1;
    if (stepped && !ignore) {
        // Down to the last dark tile: stepping on it lights just that one (all of them at once was too hard)
        if (!st.on[stand] && st.on.filter(on => !on).length === 1) st.on[stand] = true;
        else flipTile(cfg, st.on, stand);
        tone(st.on[stand] ? 620 : 380, 0.1);
    }
    // Already standing on it when it becomes the last dark one: a moment later it lights too
    if (stand >= 0 && stand === st[standKey] && stand !== st['ignored' + who] && !st.on[stand] && st.on.filter(on => !on).length === 1) {
        st[lastKey] = st[lastKey] || now();
        if (now() - st[lastKey] > 300) { st.on[stand] = true; tone(620, 0.1); }
    } else st[lastKey] = 0;
    st[standKey] = stand;
    return stepped;
}

// --- The claw machine ---

const CHUTE = 70;

function setupCrane(c) {
    const prizes = [], n = Math.max(2, c.prizes || 6), r = 15;
    const chute = { x: c.x + 10, y: c.y + c.h - CHUTE - 10, size: CHUTE };
    for (let i = 0; i < n * 40 && prizes.length < n; i++) {
        const x = c.x + 30 + Math.random() * (c.w - 60), y = c.y + c.h * 0.35 + Math.random() * (c.h * 0.65 - 30);
        if (x < chute.x + chute.size + 25 && y > chute.y - 25) continue;
        if (prizes.some(q => Math.hypot(q.x - x, q.y - y) < r * 2.6)) continue;
        prizes.push({ x, y, r, gold: prizes.length === 0, colour: ['#e84393', '#00cec9', '#6c5ce7', '#fd79a8', '#55efc4', '#fab1a0'][prizes.length % 6] });
    }
    return { x: c.x + c.w / 2, y: c.y + 40, z: 0, state: 'idle', armed: false, held: null, chute, prizes };
}

const controlPad = c => ({ x: c.control?.x ?? c.x + c.w / 2, y: c.control?.y ?? c.y + c.h + 50, size: PAD });

// Are you at the claw machine's controls? (You stand still and the claw moves instead.)
export function onControls(room = Globals.roomData) {
    const cr = room?._pz?.crane;
    return !!cr && !room._pz.solved && (cr.driving || cr.state !== 'idle');
}

// Space belongs to the claw while you are at the controls
export const puzzleWantsSpace = () => onControls();

function updateCrane(P, s) {
    const c = P.crane, cr = s.crane, p = Globals.player, pad = controlPad(c);
    const onPad = p && inBox(p.x, p.y, pad.x, pad.y, pad.size / 2);
    if (!onPad && cr.state === 'idle') { cr.armed = true; cr.driving = false; }
    if (onPad && cr.armed && cr.state === 'idle' && !cr.driving) {
        cr.driving = true;
        Object.assign(p, { x: pad.x, y: pad.y, vx: 0, vy: 0 });
        SFX.click?.(0.15);
    }
    const speed = 3.2, minX = c.x + 25, maxX = c.x + c.w - 25, minY = c.y + 25, maxY = c.y + c.h - 25;
    if (cr.driving && cr.state === 'idle') {
        const [mx, my] = moveVector();
        cr.x = Math.max(minX, Math.min(maxX, cr.x + mx * speed));
        cr.y = Math.max(minY, Math.min(maxY, cr.y + my * speed));
        if (Globals.keys.Space) {
            Globals.keys.Space = false;
            cr.state = 'down';
            tone(220, 0.3, 'sawtooth', 0.05);
        }
        return;
    }
    if (cr.state === 'down') {
        cr.z = Math.min(1, cr.z + 0.025);
        if (cr.z >= 1) {
            const near = cr.prizes.filter(q => !q.out).map(q => ({ q, d: Math.hypot(q.x - cr.x, q.y - cr.y) })).sort((a, b) => a.d - b.d)[0];
            // Dead centre always holds. A bit off, it might.
            if (near && near.d < near.q.r + 8 && (near.d < 7 || Math.random() < 0.55)) { cr.held = near.q; tone(520, 0.1, 'square', 0.08); }
            else if (near && near.d < near.q.r + 8) { spawnFloatingText(cr.x, cr.y - 30, 'slipped.', '#bbb'); }
            cr.state = 'up';
        }
    } else if (cr.state === 'up') {
        cr.z = Math.max(0, cr.z - 0.025);
        if (cr.z <= 0) cr.state = 'carry';
    } else if (cr.state === 'carry') {
        const tx = cr.chute.x + cr.chute.size / 2, ty = cr.chute.y + cr.chute.size / 2;
        const dx = tx - cr.x, dy = ty - cr.y, d = Math.hypot(dx, dy);
        // A weak claw: now and then it lets go on the way
        if (cr.held && !cr.held.gold && Math.random() < 0.003) { spawnFloatingText(cr.x, cr.y - 30, 'dropped it.', '#bbb'); cr.held = null; }
        if (d < 2.5) { cr.state = 'release'; cr.at = now(); }
        else { cr.x += (dx / d) * 2.5; cr.y += (dy / d) * 2.5; }
    } else if (cr.state === 'release') {
        if (cr.held) prizeOut(c, cr, cr.held);
        cr.held = null;
        cr.state = 'idle';
        cr.driving = false;
        cr.armed = false; // step off and on again for another go
    }
    if (cr.held) { cr.held.x = cr.x; cr.held.y = cr.y; }
}

function prizeOut(c, cr, q) {
    q.out = true;
    const pad = controlPad(c);
    SFX.coin?.(0.15);
    burst(cr.chute.x + CHUTE / 2, cr.chute.y + CHUTE / 2, q.gold ? '#f1c40f' : q.colour, 18);
    if (q.gold) { Globals.roomData._pz.done.crane = true; return; }
    // The other prizes: shards mostly, now and then something better
    if (Math.random() < 0.25) {
        const item = pickDrop(dropPool('common')) || pickDrop(dropPool('uncommon'));
        if (item) {
            Globals.groundItems.push({ x: pad.x + 60, y: pad.y, data: item, roomX: Globals.player.roomX, roomY: Globals.player.roomY, vx: 0, vy: 2, friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100 });
            return;
        }
    }
    spawnCurrencyShard(pad.x + 60, pad.y, 'green', 3 + Math.floor(Math.random() * 6));
}

// --- Bomb switches ---

// A bomb went off (Bombs.js): any bomb switch in the blast is set off for good
export function blastPuzzle(x, y, radius) {
    const room = Globals.roomData, P = puzzleOf(room), s = room?._pz;
    if (!P?.bombSwitches || !s?.bombed) return 0; // (a bonus: still there once the puzzle is done)
    let hit = 0;
    const cfg = P.bombSwitches;
    (cfg.switches || []).forEach((sw, i) => {
        if (s.bombed[i] || Math.hypot(sw.x - x, sw.y - y) > radius + (sw.size || SWITCH) / 2) return;
        s.bombed[i] = true;
        hit++;
        burst(sw.x, sw.y, '#e67e22', 24, 7);
        tone(300 + 120 * s.bombed.filter(Boolean).length, 0.2, 'square', 0.1);
        // A chance at something from the pool (a hidden one, bombed through to, pays out more often)
        const chance = sw.prize ? (cfg.itemChance ?? 1) : (sw.chance ?? cfg.bonusChance ?? 0.35);
        const item = Math.random() < chance && (pickDrop(dropPool('uncommon')) || pickDrop(dropPool('common')));
        if (item) {
            Globals.groundItems.push({ x: sw.x, y: sw.y, data: item, roomX: Globals.player.roomX, roomY: Globals.player.roomY, vx: 0, vy: 0, friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100 });
            spawnFloatingText(sw.x, sw.y - 34, sw.prize ? 'something was in there.' : 'a bonus. for breaking things.', '#f1c40f');
        } else {
            spawnCurrencyShard(sw.x, sw.y, 'green', 2 + Math.floor(Math.random() * 4));
        }
    });
    return hit;
}

// --- Shut in: walled in by crates (or blocks) with no bomb, the doors out of reach ---
// Started in there (a restart or the debug room picker puts you at a fixed spot): you're moved out at once.
// Got yourself shut in: the Keeper mocks you but won't help (Chris, 20 Dec). After a moment the lock switch comes
// into your pocket instead (Escape.js bringSwitch). Any room, not only puzzle rooms. Returns true while shut in.
const BOXED_MS = 2500;
let boxed = null, lastBoxLook = 0; // { room, since, said, offered }
export function updateBoxedIn() {
    const p = Globals.player, room = Globals.roomData, t = now();
    if (!p || !room || !(room.obstacles || []).length) { boxed = null; return false; }
    const shut = () => !canReach(p.x, p.y, p.size || 20, reachMap(false));
    if (boxed?.room !== room) boxed = null;
    if (!boxed && t - lastBoxLook < 400) return false; // (the reach map is not free: look now and then)
    lastBoxLook = t;
    if (!shut()) { boxed = null; return false; }
    if ((bombId() && (p.inventory?.bombs || 0) > 0) || (Globals.bombs || []).some(b => !b.exploding)) { boxed = null; return false; }
    if (t < (Globals.roomFreezeUntil || 0) + 600 && !boxed) { // you started in there: just move you out
        moveOut(p);
        return true;
    }
    if (!boxed) { boxed = { room, since: t, said: false }; return true; }
    if (!boxed.said) { boxed.said = true; emit(EVENTS.PUZZLE, { kind: 'boxedIn', room }); }
    if (t - boxed.since < BOXED_MS || boxed.offered) return true;
    // The Keeper won't get you out (that would be helping). The lock switch comes into your pocket instead:
    // its chain stays in there with you, and the last one breaks you out (Escape.js)
    boxed.offered = true;
    emit(EVENTS.ESCAPE, { kind: 'offer', room, pocket: true });
    return true;
}

// The end of an escape chain you did shut in (Escape.js): the crates round you give, a ring at a time
export function breakOut() {
    const p = Globals.player, room = Globals.roomData;
    if (!p || !room) return;
    const shut = () => !canReach(p.x, p.y, p.size || 20, reachMap(false));
    for (const r of [70, 100, 140, 190]) {
        if (!shut()) break;
        blastObstacles(p.x, p.y, r);
    }
    if (shut() && blocks(room).length) resetBlocks(room);
    if (shut()) moveOut(p);
    burst(p.x, p.y, '#bbb', 20, 7);
    SFX.explode?.(0.12);
    boxed = null;
}

// The lock switch's escape (Escape.js): the doors open, the puzzle left undone. Nothing for it: no banner,
// no reward, no challenge drop, and it doesn't make the puzzle harder next time.
export function escapePuzzle(room = Globals.roomData) {
    if (!puzzlePending(room)) return false;
    if (!room._pz) setup(room);
    const s = room._pz;
    Object.assign(s, { solved: true, skipped: true, escaped: true });
    if (s.crane) Object.assign(s.crane, { driving: false, state: 'idle' });
    log('Puzzle escaped (the lock switch)');
    return true;
}

function moveOut(p) {
    const W = Globals.canvas?.width || 800, H = Globals.canvas?.height || 600;
    const map = reachMap(false);
    let best = null;
    for (let y = 60; y < H - 40; y += 20) for (let x = 60; x < W - 40; x += 20) {
        if (isBlocked(x, y, (p.size || 20) + 4) || !canReach(x, y, 15, map)) continue;
        const d = Math.hypot(x - p.x, y - p.y);
        if (!best || d < best.d) best = { x, y, d };
    }
    if (best) { p.x = best.x; p.y = best.y; p.vx = 0; p.vy = 0; p.lastSafe = { x: best.x, y: best.y }; }
}

// --- Challenges (a "timeLimit" on the puzzle) ---

// Time left in a challenge (counting from when the room woke up), or null if this puzzle isn't one
export function challengeLeft(room = Globals.roomData, t = now()) {
    const P = puzzleOf(room), s = room?._pz;
    if (!P?.timeLimit || !s) return null;
    const from = Math.max(s.enteredAt || t, Globals.roomFreezeUntil || 0);
    return P.timeLimit - Math.max(0, t - from);
}

// Beat the clock: something from the pool, where you are
function challengeDrop(room) {
    const item = pickDrop(dropPool('uncommon')) || pickDrop(dropPool('common'));
    const p = Globals.player;
    if (!item || !p) return;
    Globals.groundItems.push({ challenge: true, x: p.x, y: p.y - 50, data: item, roomX: p.roomX, roomY: p.roomY, vx: 0, vy: 0, friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100 });
    spawnFloatingText(p.x, p.y - 80, 'in time. take it.', '#f1c40f');
}

// --- The puzzle timer (a HUD piece you unlock, see UI.js) ---
// Only in a timed puzzle (switches with a "timeLimit"), like the speedy timer: it shows the time you get, counts
// down once you start, and goes back to the full time if it runs out (the puzzle starts again). Solved, it stops
// on what you had left. null: no timed puzzle here (most puzzle rooms have none).
export function puzzleClock(room = Globals.roomData) {
    const P = puzzleOf(room), s = room?._pz, limit = P?.sequence?.timeLimit;
    if (!P || !s || !(limit || P.timeLimit)) return null;
    if (s.solved) return { ms: Math.max(0, s.leftMs ?? 0), down: true, done: true, skipped: !!s.skipped, failed: !!s.failed };
    if (P.timeLimit) return { ms: Math.max(0, challengeLeft(room)), down: true, done: false };
    if (s.next > 0) return { ms: Math.max(0, limit - (Date.now() - s.firstHit)), down: true, done: false };
    return { ms: limit, down: true, done: false };
}

// --- Debug ---

// Solve the puzzle in this room now (Debug: Puzzles, or Ctrl+K). Returns false if there isn't one.
export function solvePuzzle(room = Globals.roomData) {
    if (!puzzlePending(room)) return false;
    if (!room._pz) setup(room);
    solve(room, false);
    return true;
}

// Debug: every level gets as many puzzle rooms as it allows (Level.js), from the next level loaded
const FORCE_KEY = 'vv_debug_force_puzzles';
export function forcePuzzles(on) {
    if (on !== undefined) Save.set(FORCE_KEY, on ? '1' : '0');
    return Save.str(FORCE_KEY) === '1';
}

// --- Each frame ---

export function updatePuzzles() {
    const room = Globals.roomData, P = puzzleOf(room);
    if (!P) { current = null; return; }
    if (!room._pz) setup(room);
    const s = room._pz;
    if (current !== room) { current = room; enter(room); }
    if (s.solved) return;
    const t = now();

    // Killing the enemies never solves a puzzle (Chris, 20 Dec). With enemies in the room, the speedy goal is
    // theirs plus the puzzle's, so a speedy clear means both
    if (!s.goalAdded && !(room.speedGoal > 0) && room._speedGoal > 0 && enemyEntries(room).some(e => (e.count ?? 1) > 0)) {
        room._speedGoal += puzzleGoal(room);
        s.goalAdded = true;
    }

    // Target practice with no gun: the Keeper calls it a pacifist run and lets you go
    if (P.targets && !hasGun() && t > (Globals.roomFreezeUntil || 0)) {
        if (!s.pacifistAt) { s.pacifistAt = t; emit(EVENTS.PUZZLE, { kind: 'pacifist', room }); }
        if (t - s.pacifistAt > PACIFIST_MS) return solve(room, false, 'pacifist');
    }

    // A challenge (a timed puzzle): out of time, the room lets you go, empty handed
    const left = challengeLeft(room, t);
    if (left !== null && left <= 0) return solve(room, false, 'timeout');

    if (P.reset) {
        const p = Globals.player, on = p && inBox(p.x, p.y, P.reset.x, P.reset.y, (P.reset.size || 40) / 2);
        if (on && !s.onReset) resetBlocks(room);
        s.onReset = on;
    }
    if (P.conveyors) updateConveyors(P);
    if (P.pads) updatePads(P, s);
    if (P.sequence) updateSequence(P, s);
    if (P.simon) updateSimon(P, s);
    if (P.targets) updateTargets(P, s);
    if (P.tiles) updateTiles(P, s);
    if (P.crane) updateCrane(P, s);

    const parts = ['pads', 'sequence', 'simon', 'targets', 'tiles', 'crane'].filter(k => P[k]);
    if (parts.length && parts.every(k => s.done[k])) return solve(room, false);

    if (!s.stuckSaid && t - (s.enteredAt || t) > STUCK_MS) { s.stuckSaid = true; emit(EVENTS.PUZZLE, { kind: 'stuck', room }); }

    // Can it still be done? If not, the lock switch rises (Escape.js), and only then (Chris, 20 Dec)
    if (!s.unsolvable && t - (s.lastSolvableLook || 0) > 500 && t > (Globals.roomFreezeUntil || 0)) {
        s.lastSolvableLook = t;
        const why = unsolvable(room, P, s);
        if (why) {
            s.unsolvable = why;
            log(`Puzzle can't be done now (${why}): the lock switch rises`);
            emit(EVENTS.ESCAPE, { kind: 'beyond', room });
        }
    }
}

// Is there a bomb you could use? (one on you, one ticking, or one lying where you can get it)
function bombToHand(reach) {
    if (bombId() && (Globals.player?.inventory?.bombs || 0) > 0) return true;
    if ((Globals.bombs || []).some(b => !b.exploding)) return true;
    return (Globals.groundItems || []).some(i => /bomb/i.test(i.data?.type || '') && canReach(i.x, i.y, 12, reach));
}

// Why this puzzle can't be done any more, or null if it still can:
//   'reach'  - a part of it you have to stand on is walled off (crates) and there's no bomb to open it up
//   'blocks' - more heavy pads than blocks that can still be pushed (jammed in a corner, or gone into a pit),
//              and no reset plate to put them back
// (Shut in yourself is updateBoxedIn's; a shooting puzzle with no gun lets you go anyway.)
export function unsolvable(room = Globals.roomData, P = puzzleOf(room), s = room?._pz) {
    if (!P || !s || s.solved) return null;
    const p = Globals.player;
    if (!p || !canReach(p.x, p.y, p.size || 20, reachMap(false))) return null; // shut in: updateBoxedIn
    const reach = reachMap(true);
    const spots = [];
    if (!s.done?.pads) spots.push(...(P.pads || []).filter(pad => !pad.heavy && !pad.mirror));
    if (P.sequence && !P.sequence.shootable && !s.done?.sequence) spots.push(...(P.sequence.switches || []));
    if (P.simon && !s.done?.simon) spots.push(P.simon);
    if (P.tiles && !s.done?.tiles) {
        for (let i = 0; i < (P.tiles.cols || 3) * (P.tiles.rows || 3); i++) { const b = tileBox(P.tiles, i); spots.push({ x: b.x + b.size / 2, y: b.y + b.size / 2 }); }
    }
    if (P.crane?.control && !s.done?.crane) spots.push(P.crane.control);
    if (spots.some(o => !canReach(o.x, o.y, 12, reach)) && !bombToHand(reach)) return 'reach';
    const heavy = (P.pads || []).filter(pad => pad.heavy).length;
    if (heavy && !P.reset) {
        const step = 6;
        const dead = (b, dx, dy) => !blockFits(b, b.x + dx * step, b.y + dy * step) || !blockFits(b, b.x - dx * step, b.y - dy * step);
        const onPad = b => (P.pads || []).some(pad => inBox(b.x + b.w / 2, b.y + b.h / 2, pad.x, pad.y, (pad.size || PAD) / 2));
        const usable = blocks(room).filter(b => onPad(b) || !(dead(b, 1, 0) && dead(b, 0, 1))).length;
        if (usable < heavy) return 'blocks';
    }
    return null;
}

function solve(room, skipped, how = null) {
    const s = room._pz;
    const challenge = challengeLeft(room);
    s.solved = true;
    s.solvedMs = Date.now() - Math.max(s.enteredAt || 0, Globals.roomFreezeUntil || 0);
    const limit = room.puzzle?.sequence?.timeLimit;
    if (challenge !== null) s.leftMs = Math.max(0, challenge);
    else if (limit) s.leftMs = s.next > 0 && s.firstHit ? Math.max(0, limit - (Date.now() - s.firstHit)) : limit;
    s.skipped = skipped;
    if (how === 'timeout') { // a challenge you didn't beat: the doors open, and that's all
        s.failed = true;
        if (s.crane) Object.assign(s.crane, { driving: false, state: 'idle' });
        wrong();
        showBanner("TIME'S UP");
        log('Puzzle challenge failed (out of time)');
        emit(EVENTS.PUZZLE, { kind: 'timeout', room });
        return;
    }
    if (challenge !== null && !skipped && how !== 'pacifist') challengeDrop(room);
    if (s.crane) Object.assign(s.crane, { driving: false, state: 'idle' });
    const { x, y } = Globals.player;
    burst(x, y, skipped ? '#3498db' : '#2ecc71', 40, 9);
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.15, 'triangle', 0.12), i * 90));
    showBanner(how === 'pacifist' ? 'PACIFIST' : skipped ? 'PUZZLE SKIPPED!' : challenge !== null ? 'CHALLENGE BEATEN!' : 'SOLVED!');
    Globals.puzzlesSolved = (Globals.puzzlesSolved || 0) + 1;
    if (!skipped && how !== 'pacifist') solvedThisRun[puzzleId(room)] = timesSolvedThisRun(room) + 1;
    log(skipped ? 'Puzzle skipped (beat the timer)' : 'Puzzle solved');
    if (how !== 'pacifist') emit(EVENTS.PUZZLE, { kind: skipped ? 'skipped' : challenge !== null ? 'challenge' : 'solved', room }); // (he already had his say)
}

// --- Drawing (on the floor, under the player) ---

export function drawPuzzles() {
    const room = Globals.roomData, P = puzzleOf(room), ctx = Globals.ctx;
    if (!P || !ctx || !room._pz) return;
    const s = room._pz, t = now(), solved = s.solved;
    const wrongFlash = s.flashWrong && t - s.flashWrong < 400;
    ctx.save();
    if (P.conveyors) P.conveyors.forEach(c => drawConveyor(ctx, c, t));
    if (P.tiles) drawTiles(ctx, P.tiles, s.tiles, solved);
    if (P.reset) drawReset(ctx, P.reset, s.onReset);
    if (P.pads) P.pads.forEach((pad, i) => drawPad(ctx, pad, solved || !!s.padWeight?.[i], solved));
    if (P.sequence) drawSequence(ctx, P.sequence, s, solved, wrongFlash, t);
    if (P.simon) drawSimon(ctx, P.simon, s.simon, solved, wrongFlash);
    if (P.targets) {
        const clocks = !solved && P.keepLit && puzzleTimerOn();
        P.targets.forEach((tg, i) => {
            const boom = explodes(P, tg);
            const left = clocks && !boom && s.lit[i] ? Math.max(0, P.keepLit - (t - s.lit[i])) : null;
            drawTarget(ctx, tg, solved || !!s.lit[i], t, { boom, left, fuse: s.fuses?.some(f => f.i === i) });
        });
        (s.booms || []).forEach(b => drawBoom(ctx, b, t));
    }
    if (P.bombSwitches) (P.bombSwitches.switches || []).forEach((sw, i) => drawBombSwitch(ctx, sw, !!s.bombed?.[i]));
    blocks(room).forEach(b => drawBlock(ctx, b, s.padWeight && b.on));
    if (P.crane) drawCrane(ctx, P.crane, s.crane, solved);
    if (P.hint && !solved) {
        ctx.font = "12px 'Press Start 2P'";
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillText(P.hint, Globals.canvas.width / 2, 48);
    }
    ctx.restore();
}

function drawPad(ctx, pad, down, solved) {
    const size = pad.size || PAD, x = pad.x - size / 2, y = pad.y - size / 2, off = down ? 0 : -4;
    const base = pad.mirror ? '#7f8c9a' : pad.heavy ? '#4b4f58' : '#7d5a2c';
    const top = solved ? '#2ecc71' : down ? (pad.mirror ? '#d6eaf8' : '#f39c12') : base;
    if (!down) { ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4, y + 4, size, size); }
    ctx.fillStyle = top;
    ctx.fillRect(x, y + off, size, size);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.strokeRect(x + 1.5, y + off + 1.5, size - 3, size - 3);
    // What it takes: a weight (heavy), a mirror's dashed ring, or a plain step
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    const cx = pad.x, cy = pad.y + off;
    if (pad.heavy) {
        ctx.beginPath(); ctx.moveTo(cx - 12, cy + 10); ctx.lineTo(cx + 12, cy + 10); ctx.lineTo(cx + 7, cy - 6); ctx.lineTo(cx - 7, cy - 6); ctx.closePath(); ctx.fill();
        ctx.fillRect(cx - 3, cy - 11, 6, 5);
    } else if (pad.mirror) {
        ctx.setLineDash([3, 3]); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
    } else {
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - 10, cy - 10, 20, 20);
    }
}

function drawBlock(ctx, b, onPad) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(b.x + 5, b.y + 6, b.w, b.h);
    ctx.fillStyle = '#5c6b7a';
    ctx.fillRect(b.x, b.y - 6, b.w, b.h);
    ctx.fillStyle = '#3e4a56';
    ctx.fillRect(b.x, b.y + b.h - 6, b.w, 6); // its front face
    ctx.strokeStyle = onPad ? '#2ecc71' : '#9fb3c8';
    ctx.lineWidth = 2;
    ctx.strokeRect(b.x + 1, b.y - 5, b.w - 2, b.h - 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.moveTo(b.x + 8, b.y + 2); ctx.lineTo(b.x + b.w - 8, b.y + b.h - 14);
    ctx.moveTo(b.x + b.w - 8, b.y + 2); ctx.lineTo(b.x + 8, b.y + b.h - 14);
    ctx.stroke();
}

function drawReset(ctx, r, on) {
    const size = r.size || 40;
    ctx.fillStyle = on ? '#16a085' : '#2c3e50';
    ctx.fillRect(r.x - size / 2, r.y - size / 2, size, size);
    ctx.strokeStyle = '#1abc9c';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(r.x, r.y, size / 4, 0.3, Math.PI * 1.8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(r.x + size / 4, r.y - 8); ctx.lineTo(r.x + size / 4 + 4, r.y - 1); ctx.lineTo(r.x + size / 4 - 4, r.y - 1); ctx.fill();
    ctx.font = "8px 'Press Start 2P'";
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1abc9c';
    ctx.fillText('RESET', r.x, r.y + size / 2 + 12);
}

function drawConveyor(ctx, c, t) {
    const [ux, uy] = BELT[c.dir] || BELT.right, v = c.speed ?? 1.6;
    ctx.fillStyle = '#20262d';
    ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.save();
    ctx.beginPath(); ctx.rect(c.x, c.y, c.w, c.h); ctx.clip();
    const along = ux ? c.w : c.h, across = ux ? c.h : c.w, step = 30, shift = ((t / 16) * v) % step;
    ctx.strokeStyle = 'rgba(241, 196, 15, 0.45)';
    ctx.lineWidth = 4;
    for (let d = -step; d < along + step; d += step) {
        const k = (ux + uy > 0) ? d + shift : along - d - shift;
        const tip = 10 * (ux + uy > 0 ? 1 : -1);
        ctx.beginPath();
        if (ux) { const x = c.x + k; ctx.moveTo(x - tip, c.y + across * 0.2); ctx.lineTo(x, c.y + across / 2); ctx.lineTo(x - tip, c.y + across * 0.8); }
        else { const y = c.y + k; ctx.moveTo(c.x + across * 0.2, y - tip); ctx.lineTo(c.x + across / 2, y); ctx.lineTo(c.x + across * 0.8, y - tip); }
        ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = '#596673';
    ctx.lineWidth = 2;
    ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
}

function drawSequence(ctx, seq, s, solved, wrongFlash, t) {
    const list = seq.switches || [];
    const reveal = s.reveal && t - s.reveal < list.length * 700 + 600;
    list.forEach((sw, i) => {
        const size = sw.size || SWITCH, lit = solved || i < s.next;
        const showing = reveal && Math.floor((t - s.reveal) / 700) === i;
        const col = wrongFlash ? '#c0392b' : lit ? '#f39c12' : showing ? '#fff3a0' : seq.shootable ? '#8e44ad' : '#34495e';
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath(); ctx.arc(sw.x + 3, sw.y + 4, size / 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath();
        if (seq.shootable) { ctx.moveTo(sw.x, sw.y - size / 2); ctx.lineTo(sw.x + size / 2.4, sw.y); ctx.lineTo(sw.x, sw.y + size / 2); ctx.lineTo(sw.x - size / 2.4, sw.y); ctx.closePath(); }
        else ctx.arc(sw.x, sw.y, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = lit ? '#fff3a0' : 'rgba(255,255,255,0.35)';
        ctx.stroke();
        if (!seq.hidden || lit || showing || solved) {
            ctx.font = "14px 'Press Start 2P'";
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = lit ? '#2c1a00' : '#fff';
            ctx.fillText(String(i + 1), sw.x, sw.y + 1);
            ctx.textBaseline = 'alphabetic';
        }
    });
}

function drawSimon(ctx, cfg, sm, solved, wrongFlash) {
    simonPads(cfg).forEach((pd, i) => {
        const lit = solved || sm?.lit === i;
        const x = pd.x - pd.size / 2, y = pd.y - pd.size / 2;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + 4, y + 5, pd.size, pd.size);
        ctx.fillStyle = wrongFlash ? '#5a1010' : lit ? pd.lit : pd.colour;
        ctx.globalAlpha = lit || wrongFlash ? 1 : 0.55;
        ctx.fillRect(x, y, pd.size, pd.size);
        ctx.globalAlpha = 1;
        if (lit) { ctx.shadowColor = pd.lit; ctx.shadowBlur = 25; ctx.fillRect(x, y, pd.size, pd.size); ctx.shadowBlur = 0; }
        ctx.strokeStyle = 'rgba(0,0,0,0.4)';
        ctx.lineWidth = 3;
        ctx.strokeRect(x + 1.5, y + 1.5, pd.size - 3, pd.size - 3);
    });
    const rounds = cfg.rounds || [3, 4, 5];
    ctx.font = "10px 'Press Start 2P'";
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    const label = solved ? 'DONE' : sm?.phase === 'show' ? 'LISTEN' : sm?.phase === 'input' ? 'YOUR TURN' : `${Math.min(rounds.length, (sm?.round || 0) + 1)}/${rounds.length}`;
    ctx.fillText(label, cfg.x, cfg.y + 4);
}

function drawTarget(ctx, tg, lit, t, { boom = false, left = null, fuse = false } = {}) {
    const at = targetAt(tg, t), r = (tg.size || 36) / 2;
    if (boom && lit) { // blown up: a scorch mark
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.arc(at.x, at.y, r * 1.1, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(230,126,34,0.6)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(at.x, at.y, r * 0.6, 0, Math.PI * 2); ctx.stroke();
        return;
    }
    const rings = boom ? ['#2c2c2c', '#e67e22', '#2c2c2c', fuse && Math.floor(t / 60) % 2 ? '#fff' : '#e74c3c'] : ['#ecf0f1', '#c0392b', '#ecf0f1', '#c0392b'];
    rings.forEach((c, i) => {
        ctx.fillStyle = lit ? (i % 2 ? '#f1c40f' : '#fff9d6') : c;
        ctx.beginPath(); ctx.arc(at.x, at.y, r * (1 - i * 0.24), 0, Math.PI * 2); ctx.fill();
    });
    if (boom) { // a little fuse on top, so it reads as a bomb
        ctx.strokeStyle = '#e67e22'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(at.x, at.y - r); ctx.quadraticCurveTo(at.x + 4, at.y - r - 8, at.x + 9, at.y - r - 9); ctx.stroke();
        ctx.fillStyle = Math.floor(t / 120) % 2 ? '#f1c40f' : '#e74c3c';
        ctx.beginPath(); ctx.arc(at.x + 9, at.y - r - 9, 2.5, 0, Math.PI * 2); ctx.fill();
    }
    if (lit) { ctx.strokeStyle = '#f1c40f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(at.x, at.y, r + 5, 0, Math.PI * 2); ctx.stroke(); }
    if (left !== null) { // the puzzle timer: what this one has left
        ctx.font = "10px 'Press Start 2P'";
        ctx.textAlign = 'center';
        ctx.fillStyle = left < 1500 ? '#e74c3c' : '#f1c40f';
        ctx.fillText((left / 1000).toFixed(1), at.x, at.y - r - 10);
    }
}

function drawBoom(ctx, b, t) {
    const k = Math.min(1, (t - b.at) / 450);
    ctx.strokeStyle = `rgba(241,196,15,${1 - k})`;
    ctx.lineWidth = 6 * (1 - k) + 1;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.3 + 0.7 * k), 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `rgba(230,126,34,${0.35 * (1 - k)})`;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * (0.3 + 0.7 * k), 0, Math.PI * 2); ctx.fill();
}

// A cracked metal plate with a bomb on it; set off, it is blown open and glows
function drawBombSwitch(ctx, sw, done) {
    const size = sw.size || SWITCH, x = sw.x - size / 2, y = sw.y - size / 2;
    ctx.fillStyle = done ? '#e67e22' : '#4a4a4a';
    ctx.fillRect(x, y, size, size);
    ctx.strokeStyle = done ? '#ffd8a8' : '#2b2b2b';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
    ctx.strokeStyle = done ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath(); // the cracks
    ctx.moveTo(x + 6, y + 8); ctx.lineTo(sw.x - 3, sw.y - 2); ctx.lineTo(sw.x + 4, sw.y + 6); ctx.lineTo(x + size - 5, y + size - 7);
    ctx.moveTo(sw.x - 3, sw.y - 2); ctx.lineTo(sw.x + 8, y + 6);
    ctx.stroke();
    if (!done) {
        ctx.fillStyle = '#111';
        ctx.beginPath(); ctx.arc(sw.x, sw.y + 3, size / 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#e67e22';
        ctx.beginPath(); ctx.moveTo(sw.x + 3, sw.y - size / 5 + 3); ctx.quadraticCurveTo(sw.x + 6, sw.y - size / 3, sw.x + 10, sw.y - size / 3); ctx.stroke();
    }
}

function drawTiles(ctx, cfg, st, solved) {
    st.on.forEach((on, i) => {
        const b = tileBox(cfg, i), lit = solved || on;
        ctx.fillStyle = lit ? '#1abc9c' : '#1c2833';
        ctx.fillRect(b.x, b.y, b.size, b.size);
        if (lit) { ctx.shadowColor = '#1abc9c'; ctx.shadowBlur = 14; ctx.fillRect(b.x + 6, b.y + 6, b.size - 12, b.size - 12); ctx.shadowBlur = 0; }
        ctx.strokeStyle = lit ? '#a3f7e6' : '#34495e';
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x + 1, b.y + 1, b.size - 2, b.size - 2);
    });
}

function drawCrane(ctx, c, cr, solved) {
    // The cabinet: a dark floor behind glass, a chute in the corner, a rail along the top
    ctx.fillStyle = '#12091f';
    ctx.fillRect(c.x, c.y, c.w, c.h);
    const ch = cr.chute;
    ctx.fillStyle = '#000';
    ctx.fillRect(ch.x, ch.y, ch.size, ch.size);
    ctx.strokeStyle = '#f1c40f';
    ctx.lineWidth = 2;
    ctx.strokeRect(ch.x + 1, ch.y + 1, ch.size - 2, ch.size - 2);
    ctx.font = "8px 'Press Start 2P'";
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f1c40f';
    ctx.fillText('PRIZE', ch.x + ch.size / 2, ch.y + ch.size / 2 + 3);
    cr.prizes.forEach(q => {
        if (q.out || q === cr.held) return;
        drawBall(ctx, q.x, q.y, q.r, q.gold ? '#f1c40f' : q.colour, q.gold);
    });
    // The claw: its shadow on the floor shrinks as it goes down, and the claw itself gets smaller (further away)
    const scale = 1 - cr.z * 0.35;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(cr.x, cr.y + 4, 16 * (0.6 + cr.z * 0.4), 8 * (0.6 + cr.z * 0.4), 0, 0, Math.PI * 2); ctx.fill();
    if (cr.held) drawBall(ctx, cr.x, cr.y, cr.held.r * scale, cr.held.gold ? '#f1c40f' : cr.held.colour, cr.held.gold);
    ctx.strokeStyle = '#bdc3c7';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(c.x + 4, cr.y - 20); ctx.lineTo(c.x + c.w - 4, cr.y - 20); ctx.stroke(); // the rail
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cr.x, cr.y - 20); ctx.lineTo(cr.x, cr.y - 6 * scale); ctx.stroke(); // the cable
    const open = cr.held ? 0.35 : cr.state === 'down' ? 1 : 0.7;
    ctx.lineWidth = 4 * scale;
    [-1, 0, 1].forEach(k => {
        const a = Math.PI / 2 + k * open;
        ctx.beginPath();
        ctx.moveTo(cr.x, cr.y - 6 * scale);
        ctx.lineTo(cr.x + Math.cos(a) * 18 * scale, cr.y - 6 * scale + Math.sin(a) * 18 * scale);
        ctx.stroke();
    });
    ctx.fillStyle = '#95a5a6';
    ctx.beginPath(); ctx.arc(cr.x, cr.y - 6 * scale, 6 * scale, 0, Math.PI * 2); ctx.fill();
    // The glass and the frame
    ctx.fillStyle = 'rgba(160, 220, 255, 0.07)';
    ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.strokeStyle = solved ? '#2ecc71' : '#e84393';
    ctx.lineWidth = 6;
    ctx.strokeRect(c.x + 3, c.y + 3, c.w - 6, c.h - 6);
    // The control pad, and what to press
    const pad = controlPad(c);
    ctx.fillStyle = cr.driving ? '#e84393' : '#6c3483';
    ctx.fillRect(pad.x - pad.size / 2, pad.y - pad.size / 2, pad.size, pad.size);
    ctx.strokeStyle = '#f8c3dc';
    ctx.lineWidth = 2;
    ctx.strokeRect(pad.x - pad.size / 2 + 1, pad.y - pad.size / 2 + 1, pad.size - 2, pad.size - 2);
    if (!solved) {
        ctx.font = "9px 'Press Start 2P'";
        ctx.fillStyle = '#f8c3dc';
        const text = cr.driving && cr.state === 'idle' ? keyText('MOVE, SPACE TO DROP') : cr.state !== 'idle' ? '...' : 'STAND HERE';
        ctx.fillText(text, pad.x, pad.y + pad.size / 2 + 14);
    }
}

function drawBall(ctx, x, y, r, colour, gold) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2); ctx.fill();
    if (gold) {
        ctx.strokeStyle = `rgba(255, 240, 150, ${0.5 + 0.5 * Math.sin(Date.now() / 200)})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(x, y, r + 4, 0, Math.PI * 2); ctx.stroke();
    }
}
