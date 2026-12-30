// What room modifiers do while you play (the list of them is in RoomModifiers.js)
import { SFX } from './Audio.js';
import { Globals } from './Globals.js';
import { log, showBanner, spawnFloatingText } from './Utils.js';
import { freeSpot, isBlocked, isBoxy } from './Obstacles.js';
import { speedGoalFor } from './Rewards.js';
import { setWave, waveAmount } from './Wave.js';
import { MODIFIERS, modifierDoes, roomModifier, windAngle, moveVector } from './RoomModifiers.js';
import { BOUNDARY } from './Constants.js';
import { perkLevel } from './Perks.js';
import { drawBigger } from './Viewport.js';

let room = null;      // the room the state below belongs to
let banner = null;    // waiting to be shown
let played = 0;       // ms played in it since the freeze ended (pausing doesn't count)
let lastFrame = 0;
let squeezed = false; // the walls are in because of a shrink or squeeze room, not the ghost
let pulse = null;     // a squeeze room's squeeze: { phase, start, len, depth }
let shown = null;      // the modifier last seen in this room (the ghost can bring one in part way through)
let leaving = false;   // a boss's twist has ended: it eases off as if the room were beaten (see letGo)

// A boss twist is over: everything it did eases back to normal, as it does in a beaten room, until the next one
export function letGo() { leaving = true; }

const SQUEEZE_MIN = 120; // the player dies when the space left is this narrow

// How long a shrink room takes to close: three times its speedy goal, at least 40 seconds
const shrinkTime = () => Math.max(40000, 3 * speedGoalFor(Globals.roomData));

const LARGE_MAX = 45;      // radius after the first growth spurt
const LARGE_TIME = 15000;  // ms to get there: fast at first, so you see it happen, then slower
const LARGE_RATE = 2;      // then it never stops: this much more radius each second until the room is won
                           // (up to what the room can hold: a big enough player can't squeeze through the gaps)

// Player size in a large room. The normal size is kept on the player while they are bigger.
function setSize(size) {
    const p = Globals.player;
    if (!p) return;
    const normal = p.normalSize ?? p.size;
    if (size > normal) { p.normalSize = normal; p.size = size; }
    else if (p.normalSize !== undefined) { p.size = normal; delete p.normalSize; }
}

// How much bigger than normal you are (1 = normal). Your shots grow with you.
export const growth = () => { const p = Globals.player; return p?.normalSize ? p.size / p.normalSize : 1; };

// The bigger you are, the heavier: slow to get going and to turn, and you carry on a while when you let go
// (the ice room's sliding, stronger as you grow). And you pull: pickups drift in towards you, and so do
// enemies, a little.
function largeWeight() {
    const heavy = Math.max(0, Math.min(1, (growth() - 1.2) / 3)); // from a bit over normal, to fully heavy at ~4x
    if (heavy <= 0) { ice = null; return; }
    updateIce(1 - heavy * 0.9, heavy * 0.96);
    const p = Globals.player, reach = p.size * 6, pull = heavy * 1.6;
    const tug = (o, k) => {
        const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy);
        if (d < 1 || d > reach) return;
        const f = pull * k * (1 - d / reach);
        o.x += dx / d * f; o.y += dy / d * f;
    };
    (Globals.groundItems || []).forEach(it => tug(it, 1.5));
    (Globals.enemies || []).forEach(e => { if (!e.isDead && e.type !== 'boss' && e.type !== 'ghost' && !e.spawner && !e.frozen) tug(e, 0.5); });
}

function updateLarge() {
    const normal = Globals.player.normalSize ?? Globals.player.size;
    const left = 1 - Math.min(1, played / LARGE_TIME);
    const more = Math.max(0, played - LARGE_TIME) / 1000 * LARGE_RATE;
    const roomFits = (Math.min(Globals.canvas.width, Globals.canvas.height) - 2 * BOUNDARY) / 2 - 10;
    setSize(Math.min(roomFits, normal + (LARGE_MAX - normal) * (1 - left * left) + more));
}

const TURN_TIME = 45000; // ms for a full turn
let angle = 0;           // degrees the room is turned by
export const roomAngle = () => angle;

// Turn the whole room on screen. It shrinks a little so its corners stay in view all the way round.
// People who ask their system for less motion get a gentle tilt from side to side instead.
function setAngle(deg, ease = 1) {
    angle = deg;
    Globals.roomTurn = deg;
    const canvas = Globals.canvas;
    if (!canvas?.style) return;
    if (!deg) { canvas.style.transform = ''; return; }
    const fit = Math.min(1, Math.min(innerWidth, innerHeight) / Math.hypot(canvas.width, canvas.height));
    canvas.style.transform = `rotate(${deg.toFixed(2)}deg) scale(${(1 + (fit - 1) * ease).toFixed(3)})`;
}

function updateRotate() {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setAngle(calm ? Math.sin(played / 4000) * 8 || 0.01 : (played / TURN_TIME) * 360 % 360 || 0.01, Math.min(1, played / 1500));
}

let sway = 0; // how much the room wobbles, 0 to 1
export const swayAmount = () => sway;

// Sway the whole room on screen, a couple of degrees at most. That is too little to matter to the controls,
// so unlike a turning room it leaves Globals.roomTurn alone. Much less of it for people who ask for less motion.
function setSway(amount) {
    sway = amount;
    const canvas = Globals.canvas;
    if (!canvas?.style) return;
    if (!sway) { canvas.style.transform = ''; return; }
    const t = Date.now() / 1000, much = sway * (matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1);
    const part = (size, speed) => (Math.sin(t * speed) * size * much).toFixed(2);
    canvas.style.transform = `translate(${part(5, 1.7)}px, ${part(4, 2.3)}px) rotate(${part(1.8, 1.3)}deg) skew(${part(1.2, 2.1)}deg) scale(${(1 - 0.03 * sway).toFixed(3)})`;
}

// --- Dark: a circle of light round you, and round your shots ---
let dark = 0; // how dark the room is, 0 to 1
let shade = null; // the darkness, drawn on its own canvas and laid over the room
const LIGHT = 130;      // radius of your light, with the Torch upgrade
const SHOT_LIGHT = 80;  // and of each of your shots
const NO_TORCH = 0.4;   // without the torch, all of it is this much smaller: dark rooms are hard
const ENEMY_SHOT_LIGHT = 22; // enemy shots glow a little, so you can see them coming

export function drawDark() {
    if (!dark) return;
    const { canvas, ctx, player } = Globals;
    if (!shade) shade = document.createElement('canvas');
    if (shade.width !== canvas.width || shade.height !== canvas.height) { shade.width = canvas.width; shade.height = canvas.height; }
    const c = shade.getContext('2d');
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, shade.width, shade.height);
    c.fillStyle = `rgba(0, 0, 0, ${(0.97 * dark).toFixed(3)})`;
    c.fillRect(0, 0, shade.width, shade.height);
    c.globalCompositeOperation = 'destination-out';
    const light = (x, y, r) => {
        const g = c.createRadialGradient(x, y, r * 0.55, x, y, r);
        g.addColorStop(0, 'rgba(0,0,0,1)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = g;
        c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    };
    const k = perkLevel('torch') ? 1 : NO_TORCH;
    light(player.x, player.y, LIGHT * k + (player.size || 15));
    (Globals.bullets || []).forEach(b => light(b.x, b.y, b.ownerType === 'enemy' ? ENEMY_SHOT_LIGHT : SHOT_LIGHT * k));
    ctx.drawImage(shade, 0, 0);
}
export const darkness = () => dark;

// --- Ice: you keep sliding ---
let ice = null; // { x, y, vx, vy }: where the player was last frame, and how fast they are sliding
let frost = 0;  // how icy the floor looks, 0 to 1

// An ice room's floor: dark icy blue (the player stays easy to see), with a few pale streaks of shine
export function drawIce() {
    if (!frost) return;
    const ctx = Globals.ctx, w = Globals.canvas.width, h = Globals.canvas.height;
    ctx.save();
    ctx.globalAlpha = frost;
    ctx.fillStyle = '#1d3b4f';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(200, 235, 255, 0.12)';
    ctx.lineCap = 'round';
    for (let i = 0; i < 9; i++) { // fixed streaks, so the floor doesn't flicker
        const x = ((i * 0.37 + 0.11) % 1) * w, y = ((i * 0.61 + 0.23) % 1) * h, len = 40 + (i % 3) * 30;
        ctx.lineWidth = 3 + (i % 2) * 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + len, y - len * 0.6);
        ctx.stroke();
    }
    ctx.restore();
}
const GRIP = 0.06;   // how quickly you get going or change direction: lower is more slippery
const GLIDE = 0.985; // how much of your speed you keep each frame once you let go

function updateIce(grip = GRIP, glide = GLIDE) {
    const p = Globals.player;
    if (!ice || Math.hypot(p.x - ice.x, p.y - ice.y) > p.speed * 3) { ice = { x: p.x, y: p.y, vx: 0, vy: 0 }; return; } // a jump (a new room, a push out of a wall)
    // Where the controls and knocks took you this frame is where you would like to go; the ice gets you
    // there slowly, and keeps you going once you let go
    const wantX = p.x - ice.x, wantY = p.y - ice.y;
    const [mx, my] = moveVector();
    if (mx || my) { ice.vx += (wantX - ice.vx) * grip; ice.vy += (wantY - ice.vy) * grip; }
    else { ice.vx = ice.vx * glide + wantX * grip; ice.vy = ice.vy * glide + wantY * grip; } // let go: keep on sliding
    p.x = ice.x; p.y = ice.y;
    slide(p, ice.vx, ice.vy, 'player', v => { ice.vx *= v[0]; ice.vy *= v[1]; });
    ice.x = p.x; ice.y = p.y;
}

// Move something by (dx, dy), one way at a time, as far as walls and obstacles let it. bump is told
// which ways it was stopped ([1, 0] = stopped going up or down).
function slide(o, dx, dy, kind, bump) {
    const s = Globals.roomShrinkSize || 0, w = Globals.canvas.width, h = Globals.canvas.height, r = o.size || 15;
    const box = kind === 'enemy' && isBoxy(o);
    const stop = [1, 1];
    const e = s + (kind === 'player' ? r : 0); // (you stop with your edge at the wall, as when you walk)
    const nx = Math.max(BOUNDARY + e, Math.min(w - BOUNDARY - e, o.x + dx));
    if (nx !== o.x + dx) stop[0] = 0;
    if (!isBlocked(nx, o.y, r, kind, box)) o.x = nx; else stop[0] = 0;
    const ny = Math.max(BOUNDARY + e, Math.min(h - BOUNDARY - e, o.y + dy));
    if (ny !== o.y + dy) stop[1] = 0;
    if (!isBlocked(o.x, ny, r, kind, box)) o.y = ny; else stop[1] = 0;
    if (bump && (!stop[0] || !stop[1])) bump(stop);
}

// --- Wind: everything drifts one way, bullets too ---
const WIND = 0.3;       // you drift at this share of your walking speed, so you can always walk against it
const SHOT_WIND = 1.5;  // px a frame for every bullet
const ENEMY_WIND = 1.2; // px a frame for enemies that move
let gust = 0;           // how hard it blows, 0 to 1
let streaks = [];       // the lines you see blowing past

// How far the wind blows something this frame, [x, y] (a bullet unless told how hard)
export function windDrift(strength = SHOT_WIND) {
    if (!gust) return [0, 0];
    const a = windAngle() * Math.PI / 180;
    return [Math.cos(a) * strength * gust, Math.sin(a) * strength * gust];
}

function updateWind() {
    const [dx, dy] = windDrift(WIND * (Globals.player.speed || 4));
    slide(Globals.player, dx, dy, 'player');
    const [ex, ey] = windDrift(ENEMY_WIND);
    Globals.enemies.forEach(e => {
        if (e.isDead || e.type === 'ghost' || e.isBoss || e.moveType === 'static' || e.moveType?.type === 'static') return;
        slide(e, ex, ey, 'enemy');
    });
}

export function drawWind() {
    if (!gust) return;
    const { canvas, ctx } = Globals, a = windAngle() * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    while (streaks.length < 28) streaks.push({ x: Math.random() * canvas.width, y: Math.random() * canvas.height, len: 20 + Math.random() * 40, speed: 6 + Math.random() * 6 });
    ctx.save();
    ctx.strokeStyle = `rgba(200, 230, 255, ${(0.25 * gust).toFixed(3)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    streaks.forEach(l => {
        l.x += cos * l.speed; l.y += sin * l.speed;
        if (l.x < -60 || l.x > canvas.width + 60 || l.y < -60 || l.y > canvas.height + 60) {
            // back in on the side the wind comes from
            l.x = cos > 0.1 ? -50 : cos < -0.1 ? canvas.width + 50 : Math.random() * canvas.width;
            l.y = sin > 0.1 ? -50 : sin < -0.1 ? canvas.height + 50 : Math.random() * canvas.height;
            if (Math.abs(cos) > 0.1 && Math.abs(sin) > 0.1) { if (Math.random() < 0.5) l.x = Math.random() * canvas.width; else l.y = Math.random() * canvas.height; }
        }
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(l.x - cos * l.len, l.y - sin * l.len);
    });
    ctx.stroke();
    ctx.restore();
}

// --- Wall Wrap (a gun upgrade, no longer a room twist): a shot that has left the room comes back in
// on the other side, once. Returns true if it did. ---
// Where the room ends right now, for shots: the canvas, less any walls closing in (Shrink, Spiral, the
// ghost's creep) or a squeeze. { l, t, r, b } are the room's edges in room units.
export function roomBounds() {
    const w = Globals.canvas.width, h = Globals.canvas.height, s = Globals.roomShrinkSize || 0;
    return { l: Math.max(s, box.l), t: Math.max(s, box.t), r: w - Math.max(s, box.r), b: h - Math.max(s, box.b) };
}

// The Wall Wrap upgrade: out through one wall and back in at the other, of the room as big as it is now
export function wrapBullet(b) {
    if (b.wrapped) return false;
    const e = roomBounds(), w = e.r - e.l, h = e.b - e.t;
    if (b.x < e.l) b.x += w; else if (b.x > e.r) b.x -= w;
    if (b.y < e.t) b.y += h; else if (b.y > e.b) b.y -= h;
    b.wrapped = true;
    return true;
}

// Put everything back to normal when leaving a room
export function endModifier() {
    setSize(0);
    setAngle(0);
    setSway(0);
    setWave(0);
    dark = 0;
    ice = null;
    frost = 0;
    gust = 0;
    streaks = [];
    mirroring = false;
    if (squeezed) Globals.roomShrinkSize = 0;
    squeezed = false;
    pulse = null;
    box = { l: 0, t: 0, r: 0, b: 0 };
    warp = 0;
    room = null;
    shown = null;
}

function updateShrink() {
    const most = (Math.min(Globals.canvas.width, Globals.canvas.height) - SQUEEZE_MIN) / 2;
    squeezed = true;
    // (the ghost closes the walls too: whichever is further in wins)
    Globals.roomShrinkSize = Math.max(Globals.roomShrinkSize || 0, most * Math.min(1, played / shrinkTime()));
    pushInside();
    if (Globals.roomShrinkSize >= most && Globals.player.hp > 0 && !Globals.player.invuln && !Globals.gameData.debug?.godMode) {
        log("Crushed by the walls");
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "CRUSHED!", "#e74c3c");
        Globals.player.hp = 0; // the update loop takes it from here
    }
}

// Keep the player and the enemies between the moving walls. Obstacles stay put and are swallowed, so
// anything caught between one and a wall hops to the nearest free spot.
// Squeeze: every few seconds the room itself snaps smaller, by a different shape each time (from the sides,
// from top and bottom, one side, a corner, or every side by its own amount), holds there a moment, then springs
// back out with a wobble. Then a breather, and again. It is the room that gets smaller (the page shows less of
// it, and the HUD moves in with it), not a wall closing in, and it never gets small enough to crush you.
const SQUEEZE_LEFT = { w: 420, h: 300 }; // the least of the room a squeeze leaves you
let box = { l: 0, t: 0, r: 0, b: 0 };   // how far in each side is, in room units
export const squeezeBox = () => box;
const rand = (a, b) => a + Math.random() * (b - a);
function squeezeShape() {
    const W = Globals.canvas.width, H = Globals.canvas.height;
    const mostX = (W - SQUEEZE_LEFT.w) / 2, mostY = (H - SQUEEZE_LEFT.h) / 2;
    const x = () => mostX * rand(0.35, 1), y = () => mostY * rand(0.35, 1);
    const shapes = [
        () => ({ l: x(), r: x(), t: 0, b: 0 }),              // from the sides
        () => ({ l: 0, r: 0, t: y(), b: y() }),              // top and bottom
        () => ({ l: x() * 1.6, r: 0, t: 0, b: 0 }),          // one side, a long way
        () => ({ l: 0, r: x() * 1.6, t: 0, b: 0 }),
        () => ({ l: 0, r: 0, t: y() * 1.6, b: 0 }),
        () => ({ l: 0, r: 0, t: 0, b: y() * 1.6 }),
        () => ({ l: x(), r: 0, t: y(), b: 0 }),              // a corner
        () => ({ l: 0, r: x(), t: 0, b: y() }),
        () => ({ l: x(), r: x(), t: y(), b: y() }),          // every side, each its own amount
    ];
    const sh = shapes[Math.floor(Math.random() * shapes.length)]();
    // (a long squeeze from one side still leaves the least room)
    sh.l = Math.min(sh.l, W - SQUEEZE_LEFT.w - sh.r); sh.t = Math.min(sh.t, H - SQUEEZE_LEFT.h - sh.b);
    return sh;
}
let warp = 0; // how hard the room is warping: from how fast the squeeze is moving
export const squeezeWarp = () => warp;
function setBox(target, k) {
    const was = box.l + box.t + box.r + box.b;
    box = { l: target.l * k, t: target.t * k, r: target.r * k, b: target.b * k };
    const moved = Math.abs(box.l + box.t + box.r + box.b - was);
    warp = Math.max(moved, warp * 0.85); // eases off after it stops
    keepInBox();
}
// Everyone stays in what is left of the room, and shots that leave it are gone (as at any wall)
function keepInBox() {
    const W = Globals.canvas.width, H = Globals.canvas.height;
    if (!(box.l || box.t || box.r || box.b)) return;
    [Globals.player, ...Globals.enemies].forEach(o => {
        if (!o || o.isDead) return;
        const r = o.size || 15;
        o.x = Math.max(box.l + BOUNDARY + r, Math.min(W - box.r - BOUNDARY - r, o.x));
        o.y = Math.max(box.t + BOUNDARY + r, Math.min(H - box.b - BOUNDARY - r, o.y));
    });
}
// After a hold, it often goes straight on to another size and shape instead of springing back out first
// (up to three in a row), then springs back out.
const ZERO = { l: 0, t: 0, r: 0, b: 0 };
const blend = (from, to, k) => ({ l: from.l + (to.l - from.l) * k, t: from.t + (to.t - from.t) * k, r: from.r + (to.r - from.r) * k, b: from.b + (to.b - from.b) * k });
function updateSqueeze() {
    if (!pulse) pulse = { phase: 'wait', start: played, len: rand(1500, 3000), from: ZERO, shape: ZERO, run: 0 };
    const t = Math.min(1, (played - pulse.start) / pulse.len);
    if (pulse.phase === 'in') setBox(blend(pulse.from, pulse.shape, 1 - (1 - t) ** 3), 1); // fast, then easing in
    else if (pulse.phase === 'hold') setBox(pulse.shape, 1);
    else if (pulse.phase === 'out') setBox(pulse.shape, Math.max(0, Math.cos(t * Math.PI * 2.5) * (1 - t) ** 2)); // springs back
    else setBox(ZERO, 0);
    if (t >= 1) {
        const { phase, shape, run } = pulse;
        if (phase === 'wait' || (phase === 'hold' && run < 3 && Math.random() < 0.55)) {
            // Squeeze in (or on, from where it is now, to somewhere else)
            pulse = { phase: 'in', start: played, len: phase === 'wait' ? 450 : 500, from: phase === 'wait' ? ZERO : shape, shape: squeezeShape(), run: phase === 'wait' ? 1 : run + 1 };
            SFX.squeezeIn();
        } else if (phase === 'in') pulse = { ...pulse, phase: 'hold', start: played, len: rand(1500, 3000) };
        else if (phase === 'hold') { pulse = { ...pulse, phase: 'out', start: played, len: 900 }; SFX.squeezeOut(); }
        else pulse = { phase: 'wait', start: played, len: rand(2000, 4500), from: ZERO, shape: ZERO, run: 0 };
    }
}

// The edge of a squeezed room: the room's black border, drawn where the room now ends
export function drawSqueezeEdge() {
    if (!(box.l || box.t || box.r || box.b)) return;
    const ctx = Globals.ctx, W = Globals.canvas.width, H = Globals.canvas.height;
    ctx.save();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 8;
    ctx.strokeRect(box.l, box.t, W - box.l - box.r, H - box.t - box.b);
    ctx.restore();
}

function pushInside() {
    const s = Globals.roomShrinkSize, w = Globals.canvas.width, h = Globals.canvas.height;
    const inside = (v, r, size) => size - 2 * (s + r) < 0 ? size / 2 : Math.max(s + r, Math.min(size - s - r, v));
    [Globals.player, ...Globals.enemies].forEach(o => {
        if (o.isDead || o.type === 'ghost') return;
        const r = o.size || 15, box = o !== Globals.player && isBoxy(o), kind = o === Globals.player ? 'player' : 'enemy';
        const x = inside(o.x, r, w), y = inside(o.y, r, h);
        if (x === o.x && y === o.y) return;
        o.x = x; o.y = y;
        // (for the player too, the free spot is off the pits and spikes)
        if (isBlocked(x, y, r, kind, box)) Object.assign(o, freeSpot(x, y, r, 'enemy', box));
    });
}

// Each frame, after everything has moved
export function updateModifier() {
    const modifier = roomModifier();
    const now = Date.now();
    if (room !== Globals.roomData) {
        endModifier();
        room = Globals.roomData;
        played = 0;
        leaving = false;
        // Cleared rooms are back to normal
        banner = modifier && !room.cleared ? MODIFIERS[modifier].banner : null;
        if (modifierDoes('backwards', modifier) && perkLevel('unconfused') && !room.cleared) banner = "CAN'T BE CONFUSED"; // the upgrade
        if (modifierDoes('dark', modifier) && perkLevel('torch') && !room.cleared) banner = 'LIGHT YOUR TORCH'; // the upgrade
        shown = modifier;
    }
    // The ghost brought a twist in with her
    if (modifier !== shown) {
        if (modifier && modifier === room.ghostModifier) { banner = MODIFIERS[modifier].banner; played = 0; }
        if (modifier && modifier === room.bossTwist) {
            // A boss's next twist: whatever is left of the last one goes, and this one starts from nothing
            setAngle(0); setSway(0); setWave(0); setSize(0);
            leaving = false;
            banner = MODIFIERS[modifier].banner;
            played = 0;
        }
        shown = modifier;
    }
    const ghostTwist = !!modifier && (modifier === room.ghostModifier || modifier === room.bossTwist);
    // Wait for any other banner (a key bonus) to finish
    if (banner && Globals.elements.perfect?.style.display !== 'block') {
        showBanner(banner);
        banner = null;
    }

    const active = (!room.cleared || ghostTwist) && now >= (Globals.roomFreezeUntil || 0);
    if (active) played += Math.max(0, Math.min(100, now - lastFrame));
    lastFrame = now;

    const shrinking = modifierDoes('shrink', modifier) && active, squeezing = modifierDoes('squeeze', modifier) && active;
    if (shrinking) updateShrink();
    else if (squeezed) {
        // Beaten: the walls slide back
        Globals.roomShrinkSize = Math.max(0, Globals.roomShrinkSize - 4);
        if (!Globals.roomShrinkSize) squeezed = false;
    }
    if (squeezing) updateSqueeze();
    else if (box.l + box.t + box.r + box.b >= 1) setBox(box, 0.9); // beaten: the room opens back up
    else { box = { l: 0, t: 0, r: 0, b: 0 }; warp = 0; }

    if (modifierDoes('rotate', modifier) && active) updateRotate();
    else if (angle && (room.cleared || leaving)) {
        // Beaten: it swings back upright, whichever way is shorter
        const left = angle > 180 ? angle - 360 : angle;
        setAngle(Math.abs(left) <= 4 ? 0 : left - Math.sign(left) * 4, Math.min(1, Math.abs(left) / 45));
    }

    if (modifierDoes('wobble', modifier) && active) setSway(Math.min(1, sway + 0.02));
    else if (sway && (room.cleared || leaving)) setSway(Math.max(0, sway - 0.02)); // beaten: it settles down

    if (modifierDoes('wave', modifier) && active) setWave(waveAmount() + 0.02);
    else if (waveAmount() && (room.cleared || leaving)) setWave(waveAmount() - 0.02); // beaten: flat again

    // Once the room is beaten the lights come up, the wind drops, and the ice and the wrap stop
    if (modifierDoes('dark', modifier) && active) dark = Math.min(1, dark + 0.03);
    else if (dark) dark = Math.max(0, dark - 0.02);

    if (modifierDoes('ice', modifier) && active) updateIce();
    else if (!(modifier === 'large' && active)) ice = null; // (a large room uses the sliding too, see largeWeight)
    if (modifierDoes('ice', modifier) && !room.cleared) frost = Math.min(1, frost + 0.05); // beaten: it melts away
    else if (frost) frost = Math.max(0, frost - 0.02);

    if (modifierDoes('wind', modifier) && active) gust = Math.min(1, gust + 0.02);
    else if (gust) gust = Math.max(0, gust - 0.02);
    if (gust) updateWind();


    mirroring = modifierDoes('mirror', modifier) && active;
    if (mirroring) updateMirror();

    if (modifier === 'large' && active) { updateLarge(); largeWeight(); }
    else if (Globals.player.normalSize !== undefined && (room.cleared || leaving)) setSize(Globals.player.size - 1); // beaten
}

export const isSqueezing = () => squeezed;

// --- Mirror: a copy of you, the other way round (through the middle of the room) ---
// It goes where you don't: move right and it moves left, move up and it moves down. It doesn't block
// anything, but it can be hit: an enemy or an enemy's shot that touches it hurts you.
let mirroring = false;
export const mirrorOf = (p = Globals.player) => ({ x: Globals.canvas.width - p.x, y: Globals.canvas.height - p.y, size: p.size || 15 });
export const isMirroring = () => mirroring;

function updateMirror() {
    const p = Globals.player, m = mirrorOf(p);
    if (!p || p.hp <= 0) return;
    // Its own shots hit it as they would you
    const shot = (Globals.bullets || []).findIndex(b => b.canDamagePlayer && b.ownerType !== 'player' && Math.hypot(b.x - m.x, b.y - m.y) < m.size + (b.size || 4));
    if (shot >= 0 && hurt(1)) { Globals.bullets.splice(shot, 1); return; }
    const en = Globals.enemies.find(e => !e.isDead && !e.isStatDisplay && !e.harmless && e.type !== 'ghost_trophy' && Math.hypot(e.x - m.x, e.y - m.y) < m.size + (e.size || 15));
    if (en) hurt(en.damage || 1);
}

function hurt(amount) {
    const p = Globals.player;
    if (p.invuln || Date.now() < (p.invulnUntil || 0)) return false;
    Globals.takeDamage?.(amount);
    return true;
}

// Drawn after you: the same colour, see-through, with a pale ring so it reads as a reflection
export function drawMirror() {
    if (!mirroring) return;
    const { ctx, player: p } = Globals, m = mirrorOf(p);
    ctx.save();
    drawBigger(ctx, m);
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = p.colour || '#5dade2';
    const r = m.size;
    ctx.beginPath();
    // Your shape, upside down (a reflection through the middle of the room)
    if (p.shape === 'square') ctx.rect(m.x - r, m.y - r, r * 2, r * 2);
    else if (p.shape === 'triangle') { ctx.moveTo(m.x, m.y + r); ctx.lineTo(m.x + r, m.y - r); ctx.lineTo(m.x - r, m.y - r); ctx.closePath(); }
    else ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = '#d6eaf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.stroke();
    ctx.restore();
}
