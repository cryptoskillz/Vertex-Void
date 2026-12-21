// Bosses.js - Shared boss tools. Everything here is set in the enemy's JSON, so any enemy can use it.
//   "moves":  [{ "type": ..., "windup": ms, "stun": ms, ... }]  done in turn, each with a warning first:
//       leap    - marks the spot you are on, then lands there ("radius", "pit": true leaves a hole)
//       charge  - shows the line, then runs along it until it hits something ("speed")
//       ring    - swells, then fires "count" bullets all around ("speed", "size")
//       echo    - shows the path you just took, then runs along it ("speed"); its fakes follow it one by one
//       decoys  - leaves "count" fakes around you and hides among them
//       bigGun  - a laser follows you, locks, then a shell goes off there ("radius", "shards", "pit")
//     "needs"/"without": a part name; the move is only used while that part is / isn't still on
//   "rest":   ms of walking about between moves
//   "phases": [{ "below": 0.5, "banner": "...", "regrow": true, ...any fields to change }]
//   "ring":   { "count", "radius", "spin", ...any limb fields }  shield pieces that circle it
//   "ring2":  the same again: a second ring (give it the other "spin" and it turns the other way)
//   "twister": { "every", "warn", "twists": [modifier names] }  its attack is the room: every "every" ms (after
//             "warn" ms of warning) the room takes a new twist (RoomModifiers.js). It goes when the boss does.
//   "box":    { "radius", "wallHp", "thickness", "turn" }  a little room round it: four walls you have to shoot off
//             one by one, and it can't be hurt until they're all gone. It keeps turning to put a wall between you.
//   "hazards": { "every", "warn", "max", "size", "kinds": ["pit", "spike"] }  holes and spikes come up in the floor
//             at random (each marked for "warn" ms first, never right under you), up to "max" of them.
//   A phase can wait for the box to come down instead of for its health: { "boxDown": true, ... }
//   "twister" can also have "sizes": [[w, h], ...]: with each new twist the room grows or shrinks to one of
//             them (everything in it moves with it), and goes back to its own size when the twister goes.
//   "split":  { "at": 0.5, "into": 2, "times": 2, "scale": 0.7 }  breaks into smaller ones
//   "poop":   { "every", "timer", "radius", "damage", "max" }  drops bombs. Shoot one to set it off: only then does it hurt them
// "harmless": true  touching it never hurts you (the first boss is too scared to fight back).
//   Its old leap waits in "miniGameMoves", which nothing reads yet.
// After a move with "stun" it is dazed: it takes double damage and touching it doesn't hurt you.
import { Globals } from './Globals.js';
import { BOUNDARY } from './Constants.js';
import { log, showBanner, spawnFloatingText } from './Utils.js';
import { SFX } from './Audio.js';
import { takeDamage } from './Entities.js';
import { inTrophyRoom } from './Trophies.js';
import { spawnBullet } from './Weapons.js';
import { getObstacles, isBlocked, isBoxy } from './Obstacles.js';
import { assemble } from './Transformer.js';
import { MODIFIERS } from './RoomModifiers.js';
import { letGo } from './ModifierEffects.js';

const FRAME = 1000 / 60;
const TRAIL_MS = 2500; // how much of your path an echo remembers
const ECHO_GAP = 220; // ms between each fake setting off along it
const uid = () => Math.random().toString(36).slice(2);
const copy = v => JSON.parse(JSON.stringify(v));
const alive = fn => Globals.enemies.filter(e => !e.isDead && fn(e));
const partsOf = en => alive(e => e.partOf && e.partOf === en.partsId);
const hasPart = (en, part) => partsOf(en).some(p => p.part === part);
const fakesOf = en => partsOf(en).filter(p => p.decoy);

// Along a list of points, as far as "left" allows; the points passed are used up
function walkPath(en, path, left) {
    while (left > 0 && path.length) {
        const to = path[0], d = Math.hypot(to.x - en.x, to.y - en.y);
        if (d <= left) { en.x = to.x; en.y = to.y; path.shift(); left -= d; }
        else { en.x += (to.x - en.x) / d * left; en.y += (to.y - en.y) / d * left; left = 0; }
    }
}

export const isStunned = en => en.act?.step === 'stun';
export const isHolding = en => !!en.act && en.act.step !== 'rest'; // doing a move: no ordinary walking
// Other pieces of a boss that split (it isn't beaten until the last one is)
export const familyLeft = en => !!en.family && alive(e => e !== en && e.family === en.family).length > 0;

// (a trophy has its own top and bottom edge, to stay clear of the header)
function clampToRoom(x, y, r, en = {}) {
    const m = Math.max(BOUNDARY, Globals.roomShrinkSize || 0) + r;
    return { x: Math.max(m, Math.min(Globals.canvas.width - m, x)), y: Math.max(en.topEdge ?? m, Math.min(en.bottomEdge ?? Globals.canvas.height - m, y)) };
}

function shake(power, ms = 300) {
    if (inTrophyRoom()) power *= 0.2; // a room full of them would never stop shaking
    Globals.screenShake.power = power;
    Globals.screenShake.endAt = Date.now() + ms;
}

function debris(x, y, n, color) {
    for (let i = 0; i < n; i++) {
        Globals.particles.push({ x, y, vx: (Math.random() - 0.5) * 12, vy: (Math.random() - 0.5) * 12, life: 1, maxLife: 0.6, size: 3 + Math.random() * 5, color });
    }
}

function blast(x, y, radius, damage, color) {
    const p = Globals.player;
    if (Math.hypot(p.x - x, p.y - y) < radius + p.size * 0.5) takeDamage(damage);
    debris(x, y, 24, color);
    SFX.explode(0.4);
    shake(15);
}

// --- Holes in the floor. Never by a door, where the portal opens, or so close together you can't get past ---
export function makePit(x, y, size = 80, max = 5) { return makeFloor('pit', x, y, size, max); }

// A pit or spikes (type) in the floor, on the same rules
export function makeFloor(type, x, y, size = 80, max = 5) {
    if (inTrophyRoom()) return false;
    const room = Globals.roomData, W = Globals.canvas.width, H = Globals.canvas.height, half = size / 2, gap = 50;
    if (getObstacles(room).filter(o => o.boss).length >= max) return false;
    const far = (px, py, d) => Math.max(Math.abs(x - px), Math.abs(y - py)) > half + d;
    if (![[W / 2, 0], [W / 2, H], [0, H / 2], [W, H / 2]].every(([px, py]) => far(px, py, 70))) return false;
    if (!far(W / 2, H / 2, 60)) return false;
    if (x - half < BOUNDARY + gap || x + half > W - BOUNDARY - gap || y - half < BOUNDARY + gap || y + half > H - BOUNDARY - gap) return false;
    const clash = getObstacles(room).some(o => x - half < o.x + o.w + gap && x + half > o.x - gap && y - half < o.y + o.h + gap && y + half > o.y - gap);
    if (clash) return false;
    room.obstacles = [...(room.obstacles || []), { type, x: x - half, y: y - half, w: size, h: size, boss: true }];
    return true;
}

// The weaker it gets, the more of the floor goes
const pitLimit = en => 2 + Math.ceil((1 - en.hp / en.maxHp) * 4);

// --- The moves. start() when the warning begins, warn(k) during it (k = 0 to 1),
//     go() when it is over, run(f) each frame after that until it returns true (f = frames passed) ---
const toPlayer = en => Math.atan2(Globals.player.y - en.y, Globals.player.x - en.x);

const MOVES = {
    leap: {
        windup: 1100,
        start(en, a, m) { Object.assign(a, clampToRoom(Globals.player.x, Globals.player.y, en.size, en)); a.radius = m.radius || 80; },
        go(en, a) { a.from = { x: en.x, y: en.y }; },
        run(en, a, f, m) {
            const k = Math.min(1, a.t / 350);
            en.x = a.from.x + (a.x - a.from.x) * k;
            en.y = a.from.y + (a.y - a.from.y) * k;
            if (k < 1) return false;
            blast(a.x, a.y, a.radius, m.damage || en.damage, en.color);
            if (m.pit) makePit(a.x, a.y, 80, pitLimit(en));
            return true;
        },
    },
    charge: {
        windup: 900,
        start(en, a) { a.angle = toPlayer(en); },
        warn(en, a, k) { if (k < 0.6) a.angle = toPlayer(en); }, // then it has made up its mind
        go(en, a) { SFX.scream(); },
        run(en, a, f, m) {
            const v = (m.speed || 9) * f;
            const x = en.x + Math.cos(a.angle) * v, y = en.y + Math.sin(a.angle) * v;
            const c = clampToRoom(x, y, en.size, en);
            const wall = c.x !== x || c.y !== y || (!en.flying && isBlocked(x, y, en.size, 'enemy', isBoxy(en)));
            if (!wall) { en.x = x; en.y = y; return a.t > 3000; }
            if (en.flying || !isBlocked(c.x, c.y, en.size, 'enemy', isBoxy(en))) { en.x = c.x; en.y = c.y; }
            debris(en.x + Math.cos(a.angle) * en.size, en.y + Math.sin(a.angle) * en.size, 16, '#bdc3c7');
            SFX.explode(0.4);
            shake(20);
            return true;
        },
    },
    ring: {
        windup: 800,
        run(en, a, f, m) {
            const n = m.count || 12, turn = (en.ringTurn = (en.ringTurn || 0) + 0.5) * Math.PI * 2 / n;
            for (let i = 0; i < n; i++) shootAt(en.x, en.y, turn + i * Math.PI * 2 / n, en.size + 5, m);
            SFX.shoot(0.2);
            return true;
        },
    },
    echo: {
        windup: 1100,
        start(en, a) {
            a.path = (en.trail || []).map(p => clampToRoom(p.x, p.y, en.size / 2, en));
            a.path.push(clampToRoom(Globals.player.x, Globals.player.y, en.size / 2, en));
            // Its fakes hold still while you look, then follow the same path, one behind the other
            fakesOf(en).forEach((d, i) => { d.act = { step: 'trace', t: 0, path: a.path.map(p => ({ ...p })), wait: (i + 1) * ECHO_GAP }; });
        },
        run(en, a, f, m) {
            const v = (m.speed || 10) * f;
            walkPath(en, a.path, v);
            const fakes = fakesOf(en).filter(d => d.act?.step === 'trace' && d.act.path.length);
            fakes.forEach(d => { d.act.t += f * FRAME; if (d.act.t >= d.act.wait) walkPath(d, d.act.path, v); });
            const done = (!a.path.length && !fakes.length) || a.t > 4000 + fakesOf(en).length * ECHO_GAP;
            if (done) fakesOf(en).forEach(d => { if (d.act?.step === 'trace') d.act = null; });
            return done;
        },
    },
    decoys: {
        windup: 600,
        ready: en => !partsOf(en).length,
        run(en, a, f, m) {
            const n = (m.count || 3) + 1, p = Globals.player, turn = Math.random() * Math.PI * 2;
            const spots = Array.from({ length: n }, (_, i) => clampToRoom(p.x + Math.cos(turn + i * Math.PI * 2 / n) * 210, p.y + Math.sin(turn + i * Math.PI * 2 / n) * 210, en.size));
            const mine = Math.floor(Math.random() * n);
            en.partsId ??= uid();
            spots.forEach((s, i) => {
                debris(s.x, s.y, 10, en.color);
                if (i === mine) { en.x = s.x; en.y = s.y; return; }
                const fake = copy({ ...en, act: null, trail: null, gunConfig: null });
                Object.assign(fake, { ...s, type: 'decoy', decoy: true, partOf: en.partsId, partsId: null, isMinion: true, solid: false, isBoss: false, hp: 1, maxHp: 1, damage: 1, gun: '', angryAfterHit: 0 });
                ['moves', 'phases', 'unlockItem', 'family', 'act', 'trail'].forEach(k => delete fake[k]);
                Globals.enemies.push(fake);
            });
            SFX.ghost();
            return true;
        },
    },
    bigGun: {
        windup: 1500,
        warn(en, a, k) {
            const gun = partsOf(en).find(p => p.part === 'gun');
            if (k < 0.65 || !a.x) { a.x = Globals.player.x; a.y = Globals.player.y; a.lock = false; }
            else if (!a.lock) { a.lock = true; SFX.click(0.4); }
            if (gun) gun.aim = Math.atan2(a.y - en.y, a.x - en.x);
        },
        go(en, a, m) {
            const gun = partsOf(en).find(p => p.part === 'gun');
            a.angle = gun?.aim ?? toPlayer(en);
            const reach = gun ? gun.reach + gun.w / 2 : en.size;
            a.shell = { x: en.x + Math.cos(a.angle) * reach, y: en.y + Math.sin(a.angle) * reach, size: m.size || 24 };
            a.radius = m.radius || 90;
            en.x -= Math.cos(a.angle) * 14; en.y -= Math.sin(a.angle) * 14; // what a kick
            Object.assign(en, clampToRoom(en.x, en.y, en.size, en));
            debris(a.shell.x, a.shell.y, 14, '#f39c12');
            SFX.explode(0.6);
            shake(25);
        },
        run(en, a, f, m) {
            const s = a.shell, p = Globals.player, v = (m.speed || 13) * f, d = Math.hypot(a.x - s.x, a.y - s.y);
            if (d > v) { s.x += (a.x - s.x) / d * v; s.y += (a.y - s.y) / d * v; } else { s.x = a.x; s.y = a.y; }
            if (d > v && Math.hypot(p.x - s.x, p.y - s.y) > s.size + p.size) return false;
            blast(s.x, s.y, a.radius, m.damage || en.damage, '#f39c12');
            for (let i = 0, n = m.shards || 8; i < n; i++) shootAt(s.x, s.y, i * Math.PI * 2 / n, 10, { speed: 4, size: 7, colour: '#f39c12' });
            if (m.pit) makePit(s.x, s.y, 80, pitLimit(en));
            return true;
        },
    },
};

function shootAt(x, y, angle, from, { speed = 4, size = 9, colour = '#FFFF00', range = 220 }) {
    const c = Math.cos(angle), s = Math.sin(angle);
    spawnBullet(x + c * from, y + s * from, c * speed, s * speed, { Bullet: { damage: 1, size, range, colour, canDamagePlayer: true } }, 'enemy');
}

const usable = (en, m) => MOVES[m.type] && (!m.needs || hasPart(en, m.needs)) && (!m.without || !hasPart(en, m.without)) && (MOVES[m.type].ready?.(en) ?? true);

function step(en, name) { en.act = name === 'rest' || name === 'stun' ? { step: name, t: 0 } : { ...en.act, step: name, t: 0 }; }

function updateMoves(en, ms) {
    if (!en.act) step(en, 'rest');
    const a = en.act;
    a.t += ms;
    if (a.step === 'rest') {
        if (a.t < (en.rest ?? 1500)) return;
        for (let i = 0; i < en.moves.length; i++) {
            const m = en.moves[(en.nextMove = (en.nextMove ?? -1) + 1) % en.moves.length];
            if (!usable(en, m)) continue;
            en.act = { step: 'windup', t: 0, move: m };
            MOVES[m.type].start?.(en, en.act, m);
            return;
        }
        a.t = 0;
        return;
    }
    if (a.step === 'stun') { if (a.t >= a.ms) step(en, 'rest'); return; }

    const m = a.move, kind = MOVES[m.type];
    if (m.needs && a.step === 'windup' && !hasPart(en, m.needs)) { step(en, 'rest'); return; } // shot off just in time
    if (a.step === 'windup') {
        const k = Math.min(1, a.t / (m.windup || kind.windup));
        a.k = k;
        kind.warn?.(en, a, k);
        if (k > 0.5) en.hitTimer = Math.floor(a.t / 80) % 2; // flashes just before it goes
        if (k < 1) return;
        step(en, 'go');
        kind.go?.(en, en.act, m);
        return;
    }
    if (!kind.run(en, a, ms / FRAME, m)) return;
    if (m.stun) {
        step(en, 'stun');
        en.act.ms = m.stun;
        spawnFloatingText(en.x, en.y - en.size - 15, 'DAZED', '#f1c40f');
    } else step(en, 'rest');
}

// Turn "ring" into limbs (Transformer.js makes them)
export function growRing(en) {
    en.limbs = [en.ring, en.ring2].filter(Boolean).flatMap((r, ring) => {
        const { count = 8, radius, spin, ...limb } = r;
        return Array.from({ length: count }, (_, ringSlot) => ({ part: 'shield', shape: 'circle', size: 24, hp: 3, damage: 1, ...limb, ring, ringSlot, ringCount: count, x: 0, y: 0 }));
    });
}

function placeParts(en, ms) {
    const parts = partsOf(en);
    if (en.ring) {
        en.ringAngle = (en.ringAngle || 0) + (en.ring.spin ?? 0.01) * ms / FRAME;
        if (en.ring2) en.ring2Angle = (en.ring2Angle || 0) + (en.ring2.spin ?? -0.01) * ms / FRAME;
        parts.filter(p => p.part === 'shield').forEach(p => {
            const r = p.ring ? en.ring2 || en.ring : en.ring, turn = p.ring ? en.ring2Angle || 0 : en.ringAngle;
            const a = turn + (p.ringSlot ?? p.slot) * Math.PI * 2 / (p.ringCount || en.limbs.length);
            p.x = en.x + Math.cos(a) * r.radius;
            p.y = en.y + Math.sin(a) * r.radius;
        });
    }
    parts.filter(p => p.part === 'gun').forEach(g => {
        if (!isHolding(en)) g.aim = toPlayer(en);
        g.aim ??= 0;
        g.x = en.x + Math.cos(g.aim) * g.reach;
        g.y = en.y + Math.sin(g.aim) * g.reach;
    });
    if (en.hadGun && !parts.some(p => p.part === 'gun')) {
        en.hadGun = false;
        showBanner('BIG GUN DOWN');
        SFX.scream();
        shake(20, 500);
    } else if (parts.some(p => p.part === 'gun')) en.hadGun = true;
}

function updatePhase(en) {
    const i = en.phase || 0, ph = en.phases[i];
    if (!ph) return;
    if (ph.boxDown ? !en.boxDown : en.hp / en.maxHp >= ph.below) return;
    en.phase = i + 1;
    const { below, banner, regrow, boxDown, ...changes } = copy(ph);
    Object.assign(en, changes);
    if (en.baseStats) Object.keys(en.baseStats).forEach(k => { if (changes[k] !== undefined) en.baseStats[k] = changes[k]; });
    if (changes.moves) { en.nextMove = -1; step(en, 'rest'); }
    if (regrow && en.ring) {
        partsOf(en).forEach(p => { p.hp = 0; p.isDead = true; p.deathTimer = 0; });
        en.partsId = en.limbs = null;
        assemble([en]);
    }
    if (changes.box) buildBox(en);
    if (banner) showBanner(banner);
    SFX.scream();
    shake(15, 400);
    log(`${en.name}: phase ${en.phase + 1}`);
}

// --- The little room (box) and the blades: parts that are long bars (shape "wall", drawn and hit along en.aim) ---
function addBars(en, part, list) {
    en.partsId ??= uid();
    const bars = list.map((b, slot) => ({
        type: 'limb', part, shape: 'wall', slot, size: b.h / 2, speed: 0, moveType: 'static', lore: {},
        solid: false, isMinion: true, partOf: en.partsId, x: en.x, y: en.y, aim: 0, color: en.color, hitColor: '#ffffff',
        deathType: 'fadeaway', deathDuration: 20, ...b,
    }));
    bars.forEach(b => { b.maxHp = b.hp; b.baseStats = { speed: 0, hp: b.hp, damage: b.damage, color: b.color, size: b.size }; });
    Globals.enemies.push(...bars);
    return bars;
}

function buildBox(en) {
    const c = en.box, r = c.radius || en.size + 30, t = c.thickness || 14;
    en.boxAngle = toPlayer(en); // wall 0 starts in your way
    en.walledIn = true;
    en.boxDown = false;
    addBars(en, 'wall', [0, 1, 2, 3].map(() => ({
        w: r * 2 + t, h: t, hp: c.wallHp || 6, damage: 0, harmless: true, color: c.color || '#d2b4de',
    })));
    debris(en.x, en.y, 16, c.color || '#d2b4de');
}

// Holes and spikes coming up at random: a spot is marked first, then the floor goes there
function updateHazards(en, ms) {
    const c = en.hazards, size = c.size || 70, kinds = c.kinds || ['pit', 'spike'];
    const marked = en.hazardMark;
    if (marked) {
        marked.left -= ms;
        if (marked.left > 0) return;
        en.hazardMark = null;
        if (makeFloor(marked.type, marked.x, marked.y, size, c.max || 6)) { debris(marked.x, marked.y, 12, marked.type === 'pit' ? '#111' : '#95a5a6'); SFX.yelp(0.1); }
        return;
    }
    en.hazardIn = (en.hazardIn ?? 600) - ms;
    if (en.hazardIn > 0) return;
    en.hazardIn = c.every || 2500;
    if (getObstacles().filter(o => o.boss).length >= (c.max || 6)) return;
    const W = Globals.canvas.width, H = Globals.canvas.height, p = Globals.player, m = BOUNDARY + 50 + size / 2;
    for (let i = 0; i < 20; i++) {
        const x = m + Math.random() * (W - 2 * m), y = m + Math.random() * (H - 2 * m);
        if (Math.hypot(x - p.x, y - p.y) < size + 90) continue; // never right under you
        if (Math.hypot(x - en.x, y - en.y) < size + en.size) continue;
        en.hazardMark = { x, y, type: kinds[Math.floor(Math.random() * kinds.length)], left: c.warn || 900, warn: c.warn || 900, size };
        return;
    }
}

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function placeBars(en, ms) {
    const parts = partsOf(en);
    const walls = parts.filter(p => p.part === 'wall');
    if (en.box && en.walledIn) {
        if (!walls.length) {
            // The last wall is down: out it comes
            en.walledIn = false;
            en.boxDown = true;
            showBanner('THE WALLS ARE DOWN');
            SFX.scream();
            shake(12, 400);
        } else if (ms > 0) {
            // Turn so the nearest wall still standing is between it and you, at most "turn" radians a frame
            const want = toPlayer(en);
            let best = null;
            walls.forEach(w => {
                const d = wrap(want - (en.boxAngle + w.slot * Math.PI / 2));
                if (!best || Math.abs(d) < Math.abs(best)) best = d;
            });
            const most = (en.box.turn ?? 0.05) * ms / FRAME;
            en.boxAngle += Math.max(-most, Math.min(most, best));
        }
        const r = en.box.radius || en.size + 30;
        walls.forEach(w => {
            const a = en.boxAngle + w.slot * Math.PI / 2;
            w.x = en.x + Math.cos(a) * r;
            w.y = en.y + Math.sin(a) * r;
            w.aim = a + Math.PI / 2; // along the side of the box
        });
    }
}

function updateSplit(en, now) {
    const s = en.split;
    if (!(s.times > 0) || en.hp <= 0 || en.hp / en.maxHp > s.at) return;
    const into = s.into || 2, scale = s.scale || 0.7, turn = Math.random() * Math.PI * 2;
    en.family ??= uid();
    en.size *= scale;
    en.hp = en.maxHp = Math.max(1, Math.ceil(en.hp / into));
    en.split = { ...s, times: s.times - 1 };
    if (en.baseStats) Object.assign(en.baseStats, { size: en.size, hp: en.hp });
    en.frozen = en.invulnerable = true;
    en.freezeEnd = now + 400; // a moment to see what happened
    en.act = null;
    debris(en.x, en.y, 20, en.color);
    const { x, y } = en;
    for (let i = 0; i < into; i++) {
        const piece = i ? copy(en) : en; // (an endless angry mode doesn't survive the copy)
        if (en.angryUntil === Infinity) piece.angryUntil = Infinity;
        Object.assign(piece, clampToRoom(x + Math.cos(turn + i * Math.PI * 2 / into) * en.size * 1.2, y + Math.sin(turn + i * Math.PI * 2 / into) * en.size * 1.2, en.size));
        piece.poopIn = 600 + i * 700;
        if (i) Globals.enemies.push(piece);
    }
    SFX.yelp();
}

function updatePoop(en, ms) {
    const c = en.poop;
    en.family ??= uid();
    en.poopIn = (en.poopIn ?? 1000) - ms;
    if (en.poopIn > 0 || Globals.bombs.filter(b => b.fromBoss === en.family).length >= (c.max || 4)) return;
    en.poopIn = c.every || 1800;
    const now = Date.now(), away = en.wanderAngle !== undefined ? en.wanderAngle + Math.PI : toPlayer(en), r = c.size || 16; // out of its behind
    const at = clampToRoom(en.x + Math.cos(away) * (en.size + r), en.y + Math.sin(away) * (en.size + r), r);
    Globals.bombs.push({
        ...at, vx: Math.cos(away) * 2, vy: Math.sin(away) * 2,
        baseR: r, maxR: c.radius || 80, explosionRadius: c.radius || 80, damage: c.damage || 1,
        timer: c.timer || 2200, timerShow: true, timerStart: now, explodeAt: now + (c.timer || 2200),
        exploding: false, explosionDuration: 400, explosionColour: '#a0522d', type: 'poop', color: '#6b4423',
        canShoot: true, solid: false, moveable: true, physics: { friction: 0.9, mass: 1, restitution: 0.5 }, friction: 0.9,
        canDamagePlayer: true, canInteract: {}, doors: {}, fromBoss: en.family,
    });
    debris(at.x, at.y, 5, '#6b4423');
    SFX.yelp(0.15);
}

// --- The Room Twister: the room is its attack ---
// Never the twists that could kill or trap you on their own (shrink, spiral) or that change the room's size (scroll)
const NO_TWIST = ['shrink', 'spiral', 'scroll'];
export const twistsOf = en => (en.twister?.twists || ['rotate', 'wobble', 'wave', 'backwards', 'dizzy', 'squeeze', 'ice', 'wind'])
    .filter(t => MODIFIERS[t] && !NO_TWIST.includes(t));

function setTwist(name) {
    const room = Globals.roomData;
    if (!room || (room.bossTwist || null) === (name || null)) return;
    if (name) room.bossTwist = name; else delete room.bossTwist;
    if (!name) letGo(); // the old twist eases off (ModifierEffects.js); a new one starts with its banner
}

// --- The room changes size: everything in it moves out (or in) with the walls, over RESIZE_MS ---
const RESIZE_MS = 700;
function applySize(w, h) {
    const c = Globals.canvas, room = Globals.roomData;
    if (!c || !room) return;
    w = Math.round(w); h = Math.round(h);
    const sx = w / c.width, sy = h / c.height;
    if (sx === 1 && sy === 1) return;
    const move = o => { if (o && typeof o.x === 'number') { o.x *= sx; o.y *= sy; } };
    [Globals.player, ...Globals.enemies, ...Globals.bullets, ...Globals.bombs, ...Globals.groundItems, ...(Globals.chests || []),
        ...(Globals.switches || []), ...Globals.particles, ...(room.obstacles || [])].forEach(move);
    if (Globals.portal?.active) move(Globals.portal);
    c.width = room.width = w;
    c.height = room.height = h;
    // Keep the player inside the new walls
    const p = Globals.player, r = p.size || 15;
    p.x = Math.max(BOUNDARY + r, Math.min(w - BOUNDARY - r, p.x));
    p.y = Math.max(BOUNDARY + r, Math.min(h - BOUNDARY - r, p.y));
}

function resizeRoom(w, h) {
    const room = Globals.roomData, c = Globals.canvas;
    if (!room || !c) return;
    room._ownSize ??= { w: c.width, h: c.height };
    room._resize = { fromW: c.width, fromH: c.height, toW: w, toH: h, start: Date.now() };
}

function updateResize(now) {
    const r = Globals.roomData?._resize;
    if (!r) return;
    const k = Math.min(1, (now - r.start) / RESIZE_MS), e = k * k * (3 - 2 * k);
    applySize(r.fromW + (r.toW - r.fromW) * e, r.fromH + (r.toH - r.fromH) * e);
    if (k >= 1) delete Globals.roomData._resize;
}

// The room's own size again (the twister has gone)
function restoreSize() {
    const own = Globals.roomData?._ownSize;
    if (!own) return;
    delete Globals.roomData._ownSize;
    resizeRoom(own.w, own.h);
    delete Globals.roomData._ownSize; // (resizeRoom noted the twisted size as its own)
}

// Between twists: the old one eases off while the room changes size, then the new one starts
const SETTLE_MS = 1000;
function updateTwister(en, ms) {
    const c = en.twister, every = c.every || 9000, warn = c.warn || 1500;
    if (en.nextTwist) {
        en.nextTwistIn -= ms;
        if (en.nextTwistIn > 0) return;
        setTwist(en.nextTwist);
        en.nextTwist = null;
        log(`${en.name}: the room twists (${Globals.roomData?.bossTwist})`);
        return;
    }
    en.twistIn = (en.twistIn ?? (c.first ?? 3000)) - ms;
    if (en.twistIn <= warn && !en.twistWarned) {
        en.twistWarned = true;
        spawnFloatingText(en.x, en.y - en.size - 20, 'THE ROOM TWISTS...', '#9b59b6');
        SFX.roomLock?.();
        shake(6, warn);
    }
    if (en.twistIn > 0) return;
    en.twistIn = every;
    en.twistWarned = false;
    const now = Globals.roomData?.bossTwist, pool = twistsOf(en).filter(t => t !== now);
    if (!pool.length) return;
    const next = pool[Math.floor(Math.random() * pool.length)];
    // A new size with it (never the one it is now)
    const sizes = (c.sizes || []).filter(([w, h]) => w !== Globals.canvas.width || h !== Globals.canvas.height);
    if (sizes.length) {
        const [w, h] = sizes[Math.floor(Math.random() * sizes.length)];
        resizeRoom(w, h);
    }
    if (!now && !sizes.length) { setTwist(next); return; }
    setTwist(null);
    en.nextTwist = next;
    en.nextTwistIn = SETTLE_MS;
}

let last = 0;

// Each frame, after the enemies have moved
export function updateBosses(now = Date.now()) {
    const ms = Math.min(100, Math.max(0, now - last)); // (nothing is missed or rushed after a pause)
    last = now;
    // A twist stays only while a twister is there to hold it (dead, run off or left behind: the room lets go)
    const twisterHere = Globals.enemies.some(e => e.twister && !e.isDead);
    if (Globals.roomData?.bossTwist && !twisterHere) setTwist(null);
    if (Globals.roomData?._ownSize && !twisterHere) restoreSize();
    updateResize(now);
    Globals.enemies.filter(en => en.moves || en.phases || en.ring || en.split || en.poop || en.twister || en.box || en.hazards).forEach(en => {
        if (en.isDead) {
            partsOf(en).forEach(p => { p.isDead = true; p.deathTimer = 30; }); // shields, fakes and guns go with it
            if (en.poop && !familyLeft(en)) Globals.bombs = Globals.bombs.filter(b => b.fromBoss !== en.family || b.exploding);
            return;
        }
        if (en.moves?.some(m => m.type === 'echo')) {
            en.trail = [...(en.trail || []), { x: Globals.player.x, y: Globals.player.y, t: now }].filter(p => now - p.t < TRAIL_MS);
        }
        const waiting = en.frozen || now < (Globals.bossIntroEndTime || 0);
        if (!waiting) {
            if (en.phases) updatePhase(en);
            if (en.split) updateSplit(en, now);
            if (en.moves) updateMoves(en, ms);
            if (en.poop && !en.frozen) updatePoop(en, ms);
            if (en.twister && !en.frozen) updateTwister(en, ms);
        }
        if (en.act?.move?.type !== 'echo') fakesOf(en).forEach(d => { if (d.act?.step === 'trace') d.act = null; }); // cut short: they walk again
        placeParts(en, waiting ? 0 : ms);
        if (en.box) placeBars(en, waiting ? 0 : ms);
        if (en.hazards && !waiting && !en.frozen) updateHazards(en, ms);
        en.hideHealth = partsOf(en).some(p => p.decoy); // its health bar would give it away
    });
}

// --- Warnings, on the floor under everybody ---
export function drawBossWarnings() {
    const ctx = Globals.ctx;
    // Where the floor is about to go
    Globals.enemies.filter(en => en.hazardMark && !en.isDead).forEach(en => {
        const m = en.hazardMark, k = 1 - m.left / m.warn, h = m.size / 2;
        ctx.save();
        ctx.strokeStyle = `rgba(155, 89, 182, ${0.4 + 0.6 * k})`;
        ctx.fillStyle = `rgba(155, 89, 182, ${0.15 + 0.25 * k})`;
        ctx.lineWidth = 3;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(m.x - h, m.y - h, m.size, m.size);
        ctx.fillRect(m.x - h * k, m.y - h * k, m.size * k, m.size * k);
        ctx.restore();
    });
    Globals.enemies.filter(en => isHolding(en) && !en.isDead && en.act.move).forEach(en => {
        const a = en.act, k = a.step === 'go' ? 1 : a.k || 0, type = a.move.type;
        ctx.save();
        ctx.strokeStyle = `rgba(231, 76, 60, ${0.5 + 0.5 * k})`;
        ctx.fillStyle = 'rgba(231, 76, 60, 0.25)';
        ctx.lineWidth = 3;
        const target = (x, y, r) => {
            ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.arc(x, y, r * k, 0, Math.PI * 2); ctx.fill();
        };
        if (type === 'leap') target(a.x, a.y, a.radius);
        if (type === 'charge' && a.step === 'windup') {
            ctx.translate(en.x, en.y);
            ctx.rotate(a.angle);
            ctx.fillRect(0, -en.size, 1200 * k, en.size * 2);
            ctx.strokeRect(0, -en.size, 1200, en.size * 2);
        }
        if (type === 'ring' && a.step === 'windup') target(en.x, en.y, en.size * 2);
        if (type === 'echo' && a.path?.length) {
            ctx.setLineDash([4, 12]);
            ctx.lineCap = 'round';
            ctx.lineWidth = 8;
            ctx.beginPath();
            ctx.moveTo(en.x, en.y);
            a.path.forEach(p => ctx.lineTo(p.x, p.y));
            ctx.stroke();
        }
        if (type === 'bigGun' && a.x !== undefined) {
            target(a.x, a.y, a.radius || a.move.radius || 90);
            if (a.step === 'windup') {
                ctx.lineWidth = a.lock ? 6 : 2;
                ctx.beginPath(); ctx.moveTo(en.x, en.y); ctx.lineTo(a.x, a.y); ctx.stroke();
            }
        }
        ctx.restore();
    });
}

// --- Over everybody: the shell in flight, and stars round a dazed head ---
export function drawBossEffects() {
    const ctx = Globals.ctx, t = Date.now() / 200;
    Globals.enemies.filter(en => en.act && !en.isDead).forEach(en => {
        ctx.save();
        const s = en.act.shell;
        if (s && en.act.step === 'go') {
            ctx.shadowColor = '#f39c12';
            ctx.shadowBlur = 25;
            ctx.fillStyle = '#2c3e50';
            ctx.strokeStyle = '#f39c12';
            ctx.lineWidth = 5;
            ctx.beginPath(); ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
        if (isStunned(en)) {
            ctx.fillStyle = '#f1c40f';
            ctx.font = 'bold 18px sans-serif';
            ctx.textAlign = 'center';
            for (let i = 0; i < 3; i++) ctx.fillText('★', en.x + Math.cos(t + i * 2.1) * en.size * 0.8, en.y - en.size - 4 + Math.sin(t + i * 2.1) * 7);
        }
        ctx.restore();
    });
}
