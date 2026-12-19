// Room obstacles: walls, crates, pits and spikes.
// A room lists them in its JSON as "obstacles": [{ "type": "wall" | "crate" | "pit" | "spike", "x", "y", "w", "h" }]
// (x/y is the top-left corner, in room pixels). Rooms without their own obstacles can get a
// random layout preset when the level lists "layouts" (presets live in RoomLayouts.js).
//   wall  - blocks the player, enemies, bullets and bombs
//   crate - like a wall, but a bomb blast breaks it
//   pit   - the void: enemies walk around it, bullets and bombs pass over it,
//           and the player falls in (1 damage, put back on floor clear of the edge)
//   spike - metal floor spikes: enemies walk around them, bullets and bombs pass over them, bombs
//           can't break them, and the player can cross them but takes 1 damage (again each second)
// The obstacle list lives on the room instance in Globals.levelMap, so broken crates stay broken.
import { boxSides, drawPitSides, glassesOn, WALL_TOP } from './Glasses.js';
import { Globals } from './Globals.js';
import { BOUNDARY } from './Constants.js';
import { takeDamage } from './Entities.js';
import { LAYOUTS, LANE } from './RoomLayouts.js';
import { enemyEntries } from './RushWaves.js';

export { LAYOUTS };

export function getObstacles(room = Globals.roomData) {
    if (!room || !Array.isArray(room.obstacles)) return [];
    return room.obstacles.filter(o => o && !o.destroyed);
}

// Floor hazards: the player can step on them, enemies keep off, shots pass over
const isFloor = o => o.type === 'pit' || o.type === 'spike';
const blocksMovers = o => o.type === 'wall' || o.type === 'crate' || isFloor(o) || !o.type;
const blocksShots = o => !isFloor(o);

// Closest point on a rectangle to (x, y)
function closest(o, x, y) {
    return [Math.max(o.x, Math.min(x, o.x + o.w)), Math.max(o.y, Math.min(y, o.y + o.h))];
}

function circleHits(o, x, y, r) {
    const [cx, cy] = closest(o, x, y);
    return (x - cx) ** 2 + (y - cy) ** 2 < r * r;
}

// A square that reaches r either side of (x, y)
function boxHits(o, x, y, r) {
    return x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h;
}

// Squares and triangles are drawn right out to their corners, so a circle of the same size would
// let the corners poke into walls. They use a box against obstacles; other shapes fit in the circle.
export function isBoxy(en) {
    return en?.shape === 'square' || en?.shape === 'triangle';
}

// Would a circle (or a box, if box is true) at (x, y) with radius r overlap an obstacle?
// kind: 'player' (walls, crates), 'enemy' (walls, crates, pits, spikes), 'shot' (walls, crates)
export function obstacleAt(x, y, r, kind = 'player', box = false) {
    const hits = box ? boxHits : circleHits;
    for (const o of getObstacles()) {
        if (kind === 'shot' && !blocksShots(o)) continue;
        if (kind === 'player' && isFloor(o)) continue;
        if (kind === 'enemy' && !blocksMovers(o)) continue;
        if (hits(o, x, y, r)) return o;
    }
    return null;
}

export function isBlocked(x, y, r, kind = 'player', box = false) {
    return !!obstacleAt(x, y, r, kind, box);
}

// Push a circle (or box) out of any obstacle it overlaps. Returns true if it moved.
export function pushOut(obj, r, kind = 'player', box = false) {
    let moved = false;
    for (let pass = 0; pass < 3; pass++) {
        const o = obstacleAt(obj.x, obj.y, r, kind, box);
        if (!o) break;
        const [cx, cy] = closest(o, obj.x, obj.y);
        let dx = obj.x - cx, dy = obj.y - cy;
        let d = Math.hypot(dx, dy);
        if (box || d < 0.001) {
            // A box, or a centre inside the rectangle: leave by the nearest side
            // (only by a side that opens into the room, not one against the room's wall)
            const W = Globals.canvas?.width || 800, H = Globals.canvas?.height || 600;
            // Enemies may lean half their size into the room's own walls (see clampX in Enemies.js)
            const m = box ? r / 2 : 0;
            const exits = [
                { d: obj.x - o.x, ok: o.x - r - m > BOUNDARY, go: () => { obj.x = o.x - r; } },
                { d: o.x + o.w - obj.x, ok: o.x + o.w + r + m < W - BOUNDARY, go: () => { obj.x = o.x + o.w + r; } },
                { d: obj.y - o.y, ok: o.y - r - m > BOUNDARY, go: () => { obj.y = o.y - r; } },
                { d: o.y + o.h - obj.y, ok: o.y + o.h + r + m < H - BOUNDARY, go: () => { obj.y = o.y + o.h + r; } },
            ].filter(e => e.ok).sort((a, b) => a.d - b.d);
            if (exits.length) exits[0].go();
            else { const p = freeSpot(obj.x, obj.y, r, kind, box); obj.x = p.x; obj.y = p.y; }
        } else {
            obj.x = cx + (dx / d) * (r + 0.5);
            obj.y = cy + (dy / d) * (r + 0.5);
        }
        moved = true;
    }
    return moved;
}

// Steering push away from nearby obstacles (for enemy movement), like the room-wall push
export function avoidance(x, y, r, range = 30, box = false) {
    let ax = 0, ay = 0;
    for (const o of getObstacles()) {
        if (!blocksMovers(o)) continue;
        const [cx, cy] = closest(o, x, y);
        const dx = x - cx, dy = y - cy;
        const d = (box ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy)) - r;
        if (d < range && d > -r) {
            const push = (range - Math.max(0, d)) / range;
            const len = Math.hypot(dx, dy) || 1;
            ax += (dx / len) * push;
            ay += (dy / len) * push;
        }
    }
    return { x: ax, y: ay };
}

// Find a free spot near (x, y) for something of radius r (spawns, drops)
export function freeSpot(x, y, r, kind = 'enemy', box = false) {
    const w = Globals.canvas?.width || 800, h = Globals.canvas?.height || 600;
    const m = Math.max(BOUNDARY, Globals.roomShrinkSize || 0) + r; // the walls may have moved in
    const inRoom = (px, py) => px >= m && py >= m && px <= w - m && py <= h - m;
    if (!isBlocked(x, y, r, kind, box) && (!Globals.roomShrinkSize || inRoom(x, y))) return { x, y };
    for (let ring = 1; ring < 40; ring++) {
        const dist = ring * 15;
        for (let a = 0; a < 16; a++) {
            const ang = (a / 16) * Math.PI * 2;
            const nx = x + Math.cos(ang) * dist, ny = y + Math.sin(ang) * dist;
            if (!inRoom(nx, ny)) continue;
            if (!isBlocked(nx, ny, r, kind, box)) return { x: nx, y: ny };
        }
    }
    return { x, y };
}

// Move freshly spawned things out of obstacles
export function relocateOutOfObstacles(list, kind = 'enemy') {
    if (!getObstacles().length) return;
    (list || []).forEach(e => {
        if (!e || e.type === 'ghost' || e.type === 'ghost_trophy') return;
        const r = (e.size || 15);
        const p = freeSpot(e.x, e.y, r, kind, isBoxy(e));
        e.x = p.x; e.y = p.y;
    });
}

// --- Out of reach: something walled in by crates (or walls) can't be shot or reached without a bomb ---
// The floor you can get to from the doors (and from where you stand) without breaking anything, as a grid.
// Walls and crates block it; pits and spikes don't (your shots fly over them).
const CELL = 20, BODY = 12; // cell size, and how wide a gap you (or a shot) need
export function reachMap() {
    const w = Globals.canvas?.width || 800, h = Globals.canvas?.height || 600;
    const cols = Math.ceil(w / CELL), rows = Math.ceil(h / CELL), reach = new Uint8Array(cols * rows);
    const solid = getObstacles().filter(o => !isFloor(o));
    const open = (c, r) => {
        const x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
        return x > BOUNDARY && y > BOUNDARY && x < w - BOUNDARY && y < h - BOUNDARY && !solid.some(o => circleHits(o, x, y, BODY));
    };
    const queue = [];
    const seed = (x, y) => {
        const c = Math.floor(x / CELL), r = Math.floor(y / CELL);
        for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
            const cc = Math.min(cols - 1, Math.max(0, c + dc)), rr = Math.min(rows - 1, Math.max(0, r + dr)), i = rr * cols + cc;
            if (!reach[i] && open(cc, rr)) { reach[i] = 1; queue.push(i); }
        }
    };
    const m = BOUNDARY + CELL * 1.5;
    [[w / 2, m], [w / 2, h - m], [m, h / 2], [w - m, h / 2]].forEach(([x, y]) => seed(x, y)); // the doors
    if (Globals.player) seed(Globals.player.x, Globals.player.y);
    while (queue.length) {
        const i = queue.pop(), c = i % cols, r = (i - c) / cols;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const cc = c + dc, rr = r + dr, j = rr * cols + cc;
            if (cc < 0 || rr < 0 || cc >= cols || rr >= rows || reach[j] || !open(cc, rr)) continue;
            reach[j] = 1; queue.push(j);
        }
    }
    return { cols, rows, reach };
}

// Can you get at something at (x, y), size r? (Some of the floor it covers, or right next to it, is reachable.)
export function canReach(x, y, r = 15, map = reachMap()) {
    const { cols, rows, reach } = map, span = Math.ceil((r + CELL) / CELL);
    const c0 = Math.floor(x / CELL), r0 = Math.floor(y / CELL);
    for (let dr = -span; dr <= span; dr++) for (let dc = -span; dc <= span; dc++) {
        const c = c0 + dc, rr = r0 + dr;
        if (c >= 0 && rr >= 0 && c < cols && rr < rows && reach[rr * cols + c]) return true;
    }
    return false;
}

// Move anything walled in out to the nearest floor you can reach (a gauntlet boxed in by crates, with
// no bomb to hand, could never be beaten and the doors would stay shut)
export function moveIntoReach(list) {
    if (!getObstacles().some(o => !isFloor(o))) return;
    const map = reachMap(), { cols, reach } = map;
    (list || []).forEach(e => {
        if (!e || e.isDead || e.type === 'ghost' || e.type === 'ghost_trophy' || e.isStatDisplay || e.partOf) return;
        const r = e.size || 15;
        if (canReach(e.x, e.y, r, map)) return;
        let best = null, bestD = Infinity;
        for (let i = 0; i < reach.length; i++) {
            if (!reach[i]) continue;
            const x = (i % cols) * CELL + CELL / 2, y = Math.floor(i / cols) * CELL + CELL / 2, d = (x - e.x) ** 2 + (y - e.y) ** 2;
            if (d < bestD && !isBlocked(x, y, r, 'enemy', isBoxy(e))) { best = { x, y }; bestD = d; }
        }
        if (best) { e.x = best.x; e.y = best.y; }
    });
}

// A bomb blast breaks crates in its radius
export function blastObstacles(x, y, radius) {
    let broke = 0;
    for (const o of getObstacles()) {
        if (o.type !== 'crate') continue;
        if (circleHits(o, x, y, radius)) {
            o.destroyed = true;
            broke++;
            for (let i = 0; i < 10; i++) {
                Globals.particles?.push({
                    x: o.x + Math.random() * o.w, y: o.y + Math.random() * o.h,
                    life: 1.0, maxLife: 0.6, size: 3 + Math.random() * 3, color: '#8b5a2b'
                });
            }
        }
    }
    return broke;
}

// How long after a fall that hurt a pit can't hurt you again (ms)
export const PIT_COOLDOWN = 3000;

// Per-frame upkeep: pits, spikes, and pushing anything that ended up inside an obstacle back out
export function updateObstacles() {
    const obstacles = getObstacles();
    const p = Globals.player;
    if (!obstacles.length || !p) return;

    pushOut(p, p.size || 20, 'player');

    // Pits: falling in costs 1 health (once every few seconds, see PIT_COOLDOWN) and puts you back on solid floor, well clear of the edge
    // (your whole body plus a gap), so you don't land teetering on the lip and drop straight in again.
    const r = p.size || 20, clear = r + 24;
    const pit = obstacles.find(o => o.type === 'pit' && o.x <= p.x && p.x <= o.x + o.w && o.y <= p.y && p.y <= o.y + o.h);
    if (pit) {
        // (freeSpot: the last safe spot may be behind the walls of a squeeze room by now)
        const safe = freeSpot(p.lastSafe?.x ?? p.x, p.lastSafe?.y ?? p.y, clear, 'enemy');
        p.x = safe.x; p.y = safe.y;
        p.vx = 0; p.vy = 0;
        p.fellAt = Date.now();
        // 1 health for a fall, then a few seconds when falling in again only puts you back (game.json
        // "pitCooldown", in ms), so a few quick slips can't drain you before you know what happened
        // (and like spikes, not while you are flashing from another hit, or in the room freeze)
        if (!p.invuln && p.fellAt >= (p.invulnUntil || 0) && p.fellAt >= (p.pitSafeUntil || 0)) {
            p.pitSafeUntil = p.fellAt + (Globals.gameData?.pitCooldown ?? PIT_COOLDOWN);
            takeDamage(1);
        }
    } else if (!isBlocked(p.x, p.y, clear, 'enemy')) {
        p.lastSafe = { x: p.x, y: p.y };
    }

    // Spikes: hurt but don't stop you. They keep their own timer because a shield hit gives no
    // invulnerability, so standing on them would otherwise drain the shield every frame.
    const now = Date.now();
    const onSpikes = obstacles.some(o => o.type === 'spike' && circleHits(o, p.x, p.y, (p.size || 20) * 0.6));
    if (onSpikes && !p.invuln && now >= (p.invulnUntil || 0) && now >= (p.nextSpikeHit || 0)) {
        p.nextSpikeHit = now + (p.invulHitTimer || 1000);
        takeDamage(1);
    }

    (Globals.enemies || []).forEach(en => {
        if (en.isDead || en.type === 'ghost' || en.type === 'ghost_trophy' || en.flying || en.spawner) return; // spawn pads never move
        pushOut(en, en.size || 15, 'enemy', isBoxy(en));
    });
    (Globals.groundItems || []).forEach(it => pushOut(it, 12, 'enemy'));
    (Globals.bombs || []).forEach(b => {
        if (b.exploding) return;
        const r = b.baseR || 15;
        const before = { x: b.x, y: b.y };
        if (pushOut(b, r, 'player')) {
            // Bounce off the obstacle
            const res = b.physics?.restitution ?? 0.5;
            if (Math.abs(b.x - before.x) > Math.abs(b.y - before.y)) b.vx = -(b.vx || 0) * res;
            else b.vy = -(b.vy || 0) * res;
        }
    });
}

// Does a bullet at (x, y) hit an obstacle? Bouncing bullets reflect, others are stopped.
export function bulletHitsObstacle(b, bounce = false) {
    const o = obstacleAt(b.x, b.y, b.size || 4, 'shot');
    if (!o) return false;
    if (bounce) {
        const px = b.x - b.vx, py = b.y - b.vy;
        const xFree = !circleHits(o, px, b.y, b.size || 4);
        const yFree = !circleHits(o, b.x, py, b.size || 4);
        if (xFree && !yFree) { b.vx *= -1; b.x = px; }
        else if (yFree && !xFree) { b.vy *= -1; b.y = py; }
        else { b.vx *= -1; b.vy *= -1; b.x = px; b.y = py; }
        return 'bounce';
    }
    return true;
}

export function drawObstacles() {
    const ctx = Globals.ctx;
    const obstacles = getObstacles();
    if (!ctx || !obstacles.length) return;
    const t = Date.now() / 1000;
    ctx.save();
    const solid = glassesOn(); // the 3D glasses
    const wallTop = solid ? WALL_TOP : '#1f1712'; // (too dark to see its sides otherwise)
    // All the sides first, so a wall's side never covers the top of the next one
    const SIDES = { crate: ['#7a4e26', 20], spike: ['#2a2d33', 8], wall: ['#3c2d21', 20] };
    obstacles.forEach(o => { if (o.type !== 'pit') boxSides(ctx, o.x, o.y, o.w, o.h, ...(SIDES[o.type] || SIDES.wall)); });
    for (const o of obstacles) {
        if (o.type === 'pit') {
            drawPit(ctx, o, t);
            drawPitSides(ctx, o);
        } else if (o.type === 'spike') {
            drawSpikes(ctx, o, t);
        } else if (o.type === 'crate') {
            ctx.fillStyle = '#7a4e26';
            ctx.fillRect(o.x, o.y, o.w, o.h);
            ctx.strokeStyle = '#3b2412';
            ctx.lineWidth = 3;
            ctx.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, o.h - 3);
            ctx.beginPath();
            ctx.moveTo(o.x + 4, o.y + 4); ctx.lineTo(o.x + o.w - 4, o.y + o.h - 4);
            ctx.moveTo(o.x + o.w - 4, o.y + 4); ctx.lineTo(o.x + 4, o.y + o.h - 4);
            ctx.stroke();
        } else {
            ctx.fillStyle = wallTop;
            ctx.fillRect(o.x, o.y, o.w, o.h);
            ctx.strokeStyle = '#7a6250';
            ctx.lineWidth = 2;
            ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
        }
    }
    ctx.restore();
}

// A hole in the floor: a chipped rim, the far wall dropping away into the dark,
// narrower side walls, and a faint glow of the void a long way down
function drawPit(ctx, o, t) {
    const { x, y, w, h } = o;
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, w, h);
    const back = Math.min(h * 0.45, 46), side = Math.min(w * 0.18, 18);
    const wall = (points, x0, y0, x1, y1, from) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, from);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        points.forEach(([px, py]) => ctx.lineTo(px, py));
        ctx.fill();
    };
    // The far wall (top) catches the most light, the sides less
    wall([[x, y], [x + w, y], [x + w - side, y + back], [x + side, y + back]], 0, y, 0, y + back, '#6e5644');
    wall([[x, y], [x + side, y + back], [x + side, y + h], [x, y + h]], x, 0, x + side, 0, '#3a2c22');
    wall([[x + w, y], [x + w, y + h], [x + w - side, y + h], [x + w - side, y + back]], x + w, 0, x + w - side, 0, '#3a2c22');
    // Layers of rock on the far wall, fading as they go down
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
        const k = i / 4, ly = y + back * k * k * 1.3;
        if (ly >= y + back) break;
        ctx.strokeStyle = `rgba(20, 12, 8, ${0.7 - k * 0.5})`;
        ctx.beginPath();
        ctx.moveTo(x + side * k * 1.3, ly);
        ctx.lineTo(x + w - side * k * 1.3, ly);
        ctx.stroke();
    }
    // The void, far below
    const cx = x + w / 2, cy = y + h / 2 + back / 3, r = Math.max(w, h) / 2.2;
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, r);
    glow.addColorStop(0, `rgba(110, 50, 190, ${0.18 + 0.08 * Math.sin(t * 2)})`);
    glow.addColorStop(1, 'rgba(110, 50, 190, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x + side, y + back, w - side * 2, h - back);
    // The near edge throws a shadow onto the drop
    const near = ctx.createLinearGradient(0, y + h - 8, 0, y + h);
    near.addColorStop(0, 'rgba(0, 0, 0, 0)');
    near.addColorStop(1, 'rgba(0, 0, 0, 0.9)');
    ctx.fillStyle = near;
    ctx.fillRect(x, y + h - 8, w, 8);
    // A worn rim, a little lighter than the floor, with chips out of it (the same chips every frame)
    ctx.strokeStyle = '#6b5442';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip(); // chips bite into the rim, never into the floor around it
    ctx.fillStyle = '#000';
    let seed = Math.abs(Math.round(x * 31 + y * 17 + w * 7 + h)) || 1;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const chips = Math.round((w + h) / 30);
    for (let i = 0; i < chips; i++) {
        const along = rand(), size = 3 + rand() * 4, edge = Math.floor(rand() * 4);
        const [px, py] = [[x + along * w, y], [x + w, y + along * h], [x + along * w, y + h], [x, y + along * h]][edge];
        ctx.fillRect(px - size / 2, py - size / 2, size, size);
    }
    ctx.restore();
}

// A dark alloy plate with rows of steel spikes and a pulsing neon edge
function drawSpikes(ctx, o, t) {
    const glow = 0.55 + 0.25 * Math.sin(t * 3);
    ctx.fillStyle = '#2a2d33';
    ctx.fillRect(o.x, o.y, o.w, o.h);
    const cols = Math.max(1, Math.round((o.w - 6) / 14)), rows = Math.max(1, Math.round((o.h - 6) / 14));
    const cw = (o.w - 6) / cols, ch = (o.h - 6) / rows;
    for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
            const x = o.x + 3 + c * cw, y = o.y + 3 + r * ch;
            const tipX = x + cw / 2, tipY = y + 1, base = y + ch - 2;
            ctx.fillStyle = '#b8c0c8'; // lit face
            ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX, base); ctx.lineTo(x + 2, base); ctx.fill();
            ctx.fillStyle = '#6b747d'; // shaded face
            ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(x + cw - 2, base); ctx.lineTo(tipX, base); ctx.fill();
        }
    }
    ctx.strokeStyle = `rgba(0, 229, 255, ${glow})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
}

// Half-width of the biggest enemy a room can spawn
export function biggestEnemy(room) {
    const config = Globals.gameData?.enemyConfig || {};
    const scale = v => config.variantStats?.[v]?.size || 1;
    return Math.max(0, ...enemyEntries(room).map(g => {
        if (g.modifiers?.size) return g.modifiers.size;
        const base = Globals.enemyTemplates?.[g.type]?.size || 25;
        const random = g.randomise || g.randomiseVariant;
        return base * (random ? Math.max(1, ...(config.variants || []).map(scale)) : scale(g.variant));
    }));
}

// Give a generated room a random layout from the level's "layouts" list.
// "layoutChance" (default 0.6) is the chance a room gets one at all.
export function applyLayout(room, level = Globals.gameData, rnd = () => Globals.random()) {
    if (!room || Array.isArray(room.obstacles) || room.noLayout) return room;
    if (biggestEnemy(room) > LANE) return room; // too big to get past the walls: keep the room open
    const names = (level?.layouts || []).filter(n => LAYOUTS[n]);
    if (!names.length) return room;
    const chance = level.layoutChance ?? 0.6;
    if (rnd() >= chance) return room;
    const name = names[Math.floor(rnd() * names.length)];
    room.obstacles = LAYOUTS[name](room.width || 800, room.height || 600, rnd);
    room.layout = name;
    return room;
}
