// Room layout presets: obstacle lists for a w x h room.
// No game-state imports, so the room editor can use this file too.
// Each preset keeps the door lanes, and the room centre (where the portal and rewards appear), clear.
import { BOUNDARY, TILE_SIZE } from './Constants.js';

export const LANE = 70;        // half-width of the clear lane kept in front of each door
export const DOOR_DEPTH = 130; // how far into the room the door lanes are kept clear

export function inDoorLane(o, w, h) {
    const lanes = [
        { x: w / 2 - LANE, y: 0, w: LANE * 2, h: DOOR_DEPTH },              // top
        { x: w / 2 - LANE, y: h - DOOR_DEPTH, w: LANE * 2, h: DOOR_DEPTH }, // bottom
        { x: 0, y: h / 2 - LANE, w: DOOR_DEPTH, h: LANE * 2 },              // left
        { x: w - DOOR_DEPTH, y: h / 2 - LANE, w: DOOR_DEPTH, h: LANE * 2 }, // right
        { x: w / 2 - 50, y: h / 2 - 50, w: 100, h: 100 },                   // centre
    ];
    return lanes.some(l => o.x < l.x + l.w && o.x + o.w > l.x && o.y < l.y + l.h && o.y + o.h > l.y);
}

// Everything sits on the 40px tile grid, so obstacles line up into readable shapes
// (shrunk onto the tiles inside it, never grown, so it can't spread into a door lane; at least one tile)
const T = TILE_SIZE;
const span = (a, len) => {
    const start = Math.ceil(a / T) * T, end = Math.floor((a + len) / T) * T;
    return end - start >= T ? [start, end - start] : [Math.round((a + len / 2 - T / 2) / T) * T, T];
};
const rect = (type, x, y, w, h) => {
    const [sx, sw] = span(x, w), [sy, sh] = span(y, h);
    return { type, x: sx, y: sy, w: sw, h: sh };
};

// Scatter n small obstacles of a type at random, off the door lanes and not touching each other
function scatter(type, n, w, h, rnd, size = 40) {
    const out = [];
    for (let tries = 0; out.length < n && tries < n * 30; tries++) {
        const s = size * (0.8 + rnd() * 0.6);
        const o = rect(type, BOUNDARY + 30 + rnd() * (w - 2 * BOUNDARY - 60 - s), BOUNDARY + 30 + rnd() * (h - 2 * BOUNDARY - 60 - s), s, s);
        if (inDoorLane(o, w, h)) continue;
        if (out.some(p => o.x < p.x + p.w + 30 && o.x + o.w + 30 > p.x && o.y < p.y + p.h + 30 && o.y + o.h + 30 > p.y)) continue;
        out.push(o);
    }
    return out;
}

export const LAYOUTS = {
    // Four pillars that give cover
    pillars: (w, h) => [0.25, 0.75].flatMap(fx => [0.3, 0.7].map(fy => rect('wall', w * fx - 20, h * fy - 20, 40, 40))),
    // One corner walled off: an L-shaped room
    lshape: (w, h, rnd) => {
        const bw = w / 2 - LANE - 10, bh = h / 2 - LANE - 10;
        const corner = Math.floor(rnd() * 4);
        const x = corner % 2 ? w - BOUNDARY - bw : BOUNDARY;
        const y = corner < 2 ? BOUNDARY : h - BOUNDARY - bh;
        return [rect('wall', x, y, bw, bh)];
    },
    // All four corners walled off: a cross-shaped room
    cross: (w, h) => {
        const bw = Math.min(w * 0.28, w / 2 - LANE - 10), bh = Math.min(h * 0.28, h / 2 - LANE - 10);
        return [
            rect('wall', BOUNDARY, BOUNDARY, bw, bh), rect('wall', w - BOUNDARY - bw, BOUNDARY, bw, bh),
            rect('wall', BOUNDARY, h - BOUNDARY - bh, bw, bh), rect('wall', w - BOUNDARY - bw, h - BOUNDARY - bh, bw, bh),
        ];
    },
    // Four wall segments around the centre with gaps on each side
    ring: (w, h) => {
        const r = Math.min(w, h) * 0.3, t = 20, gap = 100;
        const cx = w / 2, cy = h / 2, len = r - gap / 2;
        return [
            rect('wall', cx - r, cy - r, len, t), rect('wall', cx + gap / 2, cy - r, len, t),
            rect('wall', cx - r, cy + r - t, len, t), rect('wall', cx + gap / 2, cy + r - t, len, t),
        ];
    },
    crates: (w, h, rnd) => scatter('crate', 4 + Math.floor(rnd() * 4), w, h, rnd, 36),
    pits: (w, h, rnd) => scatter('pit', 2 + Math.floor(rnd() * 2), w, h, rnd, 60),
    spikes: (w, h, rnd) => scatter('spike', 3 + Math.floor(rnd() * 3), w, h, rnd, 44),
    // Pillars for cover plus a few crates to blow up
    bunker: (w, h, rnd) => {
        const pillars = LAYOUTS.pillars(w, h);
        const crates = scatter('crate', 3, w, h, rnd, 34).filter(c => !pillars.some(p => c.x < p.x + p.w + 20 && c.x + c.w + 20 > p.x && c.y < p.y + p.h + 20 && c.y + c.h + 20 > p.y));
        return [...pillars, ...crates];
    },
};
