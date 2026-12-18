// The room tile grid: snapping, mirroring and flipping, and the checks every hand-made layout must pass.
// No game-state imports, so the room editor and the tests can use this file too.
//
// A hand-made room says "grid": 40 in its JSON: its obstacles sit on 40px tiles, and its enemies,
// turrets and chests are placed on tile centres, so the layout and the enemies are designed together.
// "mirror": true lets the game flip it left-right and/or top-bottom for variety (see mirrorRoom).
import { BOUNDARY, TILE_SIZE } from './Constants.js';

export const TILE = TILE_SIZE;

export const snapToTile = (v, tile = TILE) => Math.round(v / tile) * tile;

// Every x/y the room places something at: enemy groups (x/y, moveType, turret), chests, switches,
// rush waves, treasure spots and item stands. fn(obj, widthOfThing) is called on each object with an x/y.
function eachPlaced(room, fn) {
    const visit = (o, w = 0) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(v => visit(v, w)); return; }
        if (typeof o.x === 'number' || typeof o.y === 'number') fn(o, w);
        ['moveType', 'turret'].forEach(k => { if (o[k] && typeof o[k] === 'object') visit(o[k], w); });
    };
    visit(room.enemies);
    (room.rush?.waves || []).forEach(w => visit(w));
    visit(room.treasure);
    visit(room.stands);
    visit(room.switches);
    // Chests are placed by their top-left corner and are 40 wide
    if (room.chests && typeof room.chests === 'object') {
        Object.values(room.chests).forEach(c => { if (c && typeof c === 'object' && typeof c.x === 'number') fn(c, 40); });
    }
}

// Flip a room left-right (flipX) and/or top-bottom (flipY), in place. Obstacles, everything placed at
// an x/y and the doors all move with it. A point at x 0 (meaning "not set") stays unset.
export function mirrorRoom(room, flipX, flipY) {
    if (!room || (!flipX && !flipY)) return room;
    const W = room.width || 800, H = room.height || 600;
    (room.obstacles || []).forEach(o => {
        if (flipX) o.x = W - o.x - o.w;
        if (flipY) o.y = H - o.y - o.h;
    });
    eachPlaced(room, (o, w) => {
        if (o.x === 0 && o.y === 0) return; // 0,0 means "anywhere"
        if (flipX && typeof o.x === 'number') o.x = W - o.x - w;
        if (flipY && typeof o.y === 'number') o.y = H - o.y - w;
    });
    const d = room.doors || {};
    const swap = (a, b) => {
        const A = d[a], B = d[b];
        if (B !== undefined) d[a] = B; else delete d[a];
        if (A !== undefined) d[b] = A; else delete d[b];
    };
    if (flipX) swap('left', 'right');
    if (flipY) swap('top', 'bottom');
    Object.values(d).forEach(door => {
        if (!door) return;
        if (flipX && typeof door.x === 'number') door.x = W - door.x;
        if (flipY && typeof door.y === 'number') door.y = H - door.y;
    });
    room.flipped = `${flipX ? 'x' : ''}${flipY ? 'y' : ''}`;
    return room;
}

// Where you stand just inside each door
export function doorSpots(room) {
    const W = room.width || 800, H = room.height || 600, d = room.doors || {}, m = BOUNDARY + 30;
    return {
        top: { x: d.top?.x ?? W / 2, y: m },
        bottom: { x: d.bottom?.x ?? W / 2, y: H - m },
        left: { x: m, y: d.left?.y ?? H / 2 },
        right: { x: W - m, y: d.right?.y ?? H / 2 },
    };
}

const blocksWalking = o => o && !o.destroyed && o.type !== 'spike'; // walls, crates and pits stop you; spikes only hurt

// Can something of radius r stand at (x, y)? (blocked by the room's walls and by walls, crates and pits)
function standable(room, x, y, r, spikesBlock) {
    const W = room.width || 800, H = room.height || 600;
    if (x - r < BOUNDARY || y - r < BOUNDARY || x + r > W - BOUNDARY || y + r > H - BOUNDARY) return false;
    return !(room.obstacles || []).some(o => (blocksWalking(o) || (spikesBlock && o.type === 'spike')) &&
        x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h);
}

// Which doors can you walk to from which? Walks a 10px grid with the player's size (radius 18), never
// through walls, crates or pits (and, by default, never over spikes either: a room must not make you
// get hurt to get through it). Returns { doors: [names], reach: { top: Set(names) ... } }.
export function doorReach(room, { radius = 18, spikesBlock = true, doors = ['top', 'bottom', 'left', 'right'] } = {}) {
    const W = room.width || 800, H = room.height || 600, step = 10;
    const cols = Math.floor(W / step), rows = Math.floor(H / step);
    const spots = doorSpots(room);
    const cellOf = p => [Math.round(p.x / step), Math.round(p.y / step)];
    const reach = {};
    doors.forEach(from => {
        const seen = new Uint8Array((cols + 1) * (rows + 1));
        const [sx, sy] = cellOf(spots[from]);
        const queue = [[sx, sy]];
        seen[sy * (cols + 1) + sx] = 1;
        while (queue.length) {
            const [cx, cy] = queue.pop();
            [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
                const nx = cx + dx, ny = cy + dy;
                if (nx < 0 || ny < 0 || nx > cols || ny > rows || seen[ny * (cols + 1) + nx]) return;
                if (!standable(room, nx * step, ny * step, radius, spikesBlock)) return;
                seen[ny * (cols + 1) + nx] = 1;
                queue.push([nx, ny]);
            });
        }
        reach[from] = new Set(doors.filter(to => { const [tx, ty] = cellOf(spots[to]); return seen[ty * (cols + 1) + tx]; }));
    });
    return { doors, reach };
}

// The doors of a room that cannot reach every other door (empty when the layout is fine)
export function unreachableDoors(room, opts) {
    const { doors, reach } = doorReach(room, opts);
    const bad = [];
    doors.forEach(a => doors.forEach(b => { if (a < b && !reach[a].has(b)) bad.push(`${a}-${b}`); }));
    return bad;
}

// Enemies (and turrets) that start inside a wall, crate, pit or spikes. size(group) gives an enemy's half-width.
export function enemiesInObstacles(room, size = () => 15) {
    const out = [];
    (room.enemies || []).forEach(g => {
        const p = g.turret?.active ? g.turret : (typeof g.x === 'number' ? g : g.moveType);
        if (!p || typeof p.x !== 'number' || typeof p.y !== 'number' || (p.x === 0 && p.y === 0)) return;
        const r = size(g);
        const hit = (room.obstacles || []).find(o => p.x + r > o.x && p.x - r < o.x + o.w && p.y + r > o.y && p.y - r < o.y + o.h);
        if (hit) out.push({ type: g.type, variant: g.variant, x: p.x, y: p.y, obstacle: hit });
    });
    return out;
}

// Obstacles of a grid room that are off its tiles
export function offGrid(room, tile = room.grid || TILE) {
    return (room.obstacles || []).filter(o => [o.x, o.y, o.w, o.h].some(v => v % tile !== 0));
}
