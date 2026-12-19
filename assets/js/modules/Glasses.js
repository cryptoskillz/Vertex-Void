// Glasses.js - what the 3D glasses do to the room: everything solid gets darker sides, down and to the right.
import { Globals } from './Globals.js';
import { DOOR_SIZE, DOOR_THICKNESS } from './Constants.js';

// Worn for this run only, so they are on the player and not in the saved unlocks
export const glassesOn = () => !!(Globals.player["3dGlasses"] || Globals.player["3dglasses"]);

// A darker shade of a colour (not ctx.filter, which Safari doesn't have)
export function darker(ctx, color, by = 0.7) {
    const before = ctx.fillStyle;
    ctx.fillStyle = color;
    const got = ctx.fillStyle;
    ctx.fillStyle = before;
    // The canvas gives solid colours back as #rrggbb, and see-through ones as rgba(r, g, b, a)
    const hex = /^#(..)(..)(..)$/.exec(got);
    if (hex) return `rgb(${hex.slice(1).map(v => Math.round(parseInt(v, 16) * by)).join(',')})`;
    const rgba = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(got);
    if (rgba) return `rgba(${rgba.slice(1, 4).map(v => Math.round(v * by)).join(',')},${rgba[4] ?? 1})`;
    return color;
}

// Draw the sides of a shape; draw the shape itself on top afterwards. `path` adds it to the current path.
// The sides always go the same way on screen, also when the canvas is rotated to draw the shape.
// They are shaded: darkest at the bottom, lighter up to the top's edge, so they read as sides and not a shadow.
export function drawSides(ctx, path, color, depth = 20, { on = glassesOn(), hollow = false } = {}) {
    if (!on) return;
    ctx.save();
    ctx.shadowBlur = 0;
    const m = ctx.getTransform();
    const step = depth > 16 ? 2 : 1; // (finer on small things, where steps would show)
    for (let d = depth; d > 0; d -= step) {
        ctx.fillStyle = ctx.strokeStyle = darker(ctx, color, 0.38 + 0.37 * (1 - d / depth));
        ctx.setTransform(m.a, m.b, m.c, m.d, m.e + d / 2, m.f + d / 2);
        ctx.beginPath();
        path(ctx);
        if (hollow) ctx.stroke(); else ctx.fill();
    }
    ctx.restore();
}

// The top of a shape with sides: a thin dark rim where it meets them, and a soft shine on the top
// (light from the top left, the side away from the sides). `path` as for drawSides; call after the top is drawn.
export function drawTopEdge(ctx, path, color, { x, y, r, on = glassesOn() } = {}) {
    if (!on) return;
    ctx.save();
    ctx.shadowBlur = 0;
    if (r) {
        const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x - r * 0.2, y - r * 0.2, r * 1.1);
        g.addColorStop(0, 'rgba(255,255,255,0.35)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.08)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); path(ctx); ctx.fill();
    }
    ctx.strokeStyle = darker(ctx, color, 0.45);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); path(ctx); ctx.closePath(); ctx.stroke();
    ctx.restore();
}

export const boxSides = (ctx, x, y, w, h, color, depth) => drawSides(ctx, c => c.rect(x, y, w, h), color, depth);

export const WALL_TOP = '#5a4636', WALL_SIDE = '#2a1f17';
const TOP = 7; // how much of the room's walls you see from above; the rest of a door's depth is their side

// The walls around the room. The top and left ones show their inner side. Doors are drawn over them, so an
// open one is a gap, and a hidden one can't be told from the wall.
export function drawRoomWalls() {
    if (!glassesOn()) return;
    const ctx = Globals.ctx, s = Globals.roomShrinkSize || 0, t = DOOR_THICKNESS;
    const r = Globals.canvas.width - s, b = Globals.canvas.height - s;
    const shape = (color, ...points) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.fill();
    };
    ctx.save();
    shape(WALL_SIDE, [s + TOP, s + TOP], [r - TOP, s + TOP], [r - TOP, s + t], [s + t, s + t]);
    shape('#1d1510', [s + TOP, s + TOP], [s + t, s + t], [s + t, b - TOP], [s + TOP, b - TOP]);
    ctx.fillStyle = WALL_TOP;
    ctx.fillRect(s, s, r - s, TOP);
    ctx.fillRect(s, b - TOP, r - s, TOP);
    ctx.fillRect(s, s, TOP, b - s);
    ctx.fillRect(r - TOP, s, TOP, b - s);
    ctx.restore();
}

// A shut door (red or yellow) stands out from the wall; an open one is the gap in it
export function drawDoorSides(dir, x, y, color, open) {
    if (!glassesOn() || open) return;
    const flat = dir === 'top' || dir === 'bottom';
    boxSides(Globals.ctx, x, y, flat ? DOOR_SIZE : DOOR_THICKNESS, flat ? DOOR_THICKNESS : DOOR_SIZE, color, 10);
}

// A pit goes down instead of up: you see its far sides, at the top and left
export function drawPitSides(ctx, o) {
    if (!glassesOn()) return;
    const d = Math.min(12, o.w / 3, o.h / 3);
    const face = (color, points) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([x, y]) => ctx.lineTo(o.x + x, o.y + y));
        ctx.fill();
    };
    face('#4a3a66', [[0, 0], [o.w, 0], [o.w, d], [d, d]]);
    face('#33264a', [[0, 0], [d, d], [d, o.h], [0, o.h]]);
}
