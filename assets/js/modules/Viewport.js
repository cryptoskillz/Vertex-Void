// Fit the room to the window. A room is always the same size in game units on every screen (so a seed
// plays the same everywhere); only the picture is scaled. Every room up to the standard 1280x720 is drawn
// at one scale, worked out so the standard room fills the window beside the HUD. A bigger room (tall,
// wide, double) is scaled down further until it fits. It is worked out again when the window resizes.
export const STANDARD_ROOM = { width: 1280, height: 720 };
const HUD_SIDE = 230;  // the HUD card column left of the room (see layoutHud), kept on both sides so the room stays centred
const HUD_TOP = 70;    // the HUD chips above the room
const MARGIN = 16;
// On a phone (Touch.js) the sides only need room for a thumb and the small HUD, and the timers above are small
const TOUCH_SIDE = W => Math.min(110, W * 0.12);
const TOUCH_TOP = 24, TOUCH_BOTTOM = 4;
const onTouch = () => typeof document !== 'undefined' && !!document.body?.classList.contains('touch');
const BORDER = 8;      // the canvas's 4px border, both sides

let last = '';

// The scale the picture is drawn at for a room of w x h in a window of W x H
export function roomScale(w, h, W = window.innerWidth, H = window.innerHeight) {
    // Small windows (a laptop) give the side columns up and let the HUD tuck into the corner
    const side = W > 1100 ? HUD_SIDE : MARGIN;
    if (onTouch()) {
        const aw = Math.max(200, W - 2 * TOUCH_SIDE(W) - BORDER), ah = Math.max(120, H - TOUCH_TOP - TOUCH_BOTTOM - BORDER);
        return Math.min(aw / STANDARD_ROOM.width, ah / STANDARD_ROOM.height, aw / w, ah / h);
    }
    const availW = Math.max(200, W - 2 * side - BORDER), availH = Math.max(150, H - HUD_TOP - MARGIN - BORDER);
    const standard = Math.min(availW / STANDARD_ROOM.width, availH / STANDARD_ROOM.height);
    return Math.min(standard, availW / w, availH / h);
}

export function fitCanvas(canvas, follow = null) {
    if (!canvas) return;
    if (follow) return showAround(canvas, follow);
    if (canvas.dataset.view) {
        // Out of a scroll room: the whole room again
        delete canvas.dataset.view;
        canvas.style.transform = '';
        canvas.style.clipPath = '';
        last = '';
    }
    const key = `${canvas.width}x${canvas.height}@${window.innerWidth}x${window.innerHeight}${onTouch() ? 't' : ''}`;
    if (key === last) return;
    last = key;
    const s = roomScale(canvas.width, canvas.height);
    canvas.style.width = `${Math.round(canvas.width * s)}px`;
    canvas.style.height = `${Math.round(canvas.height * s)}px`;
    canvas.dataset.scale = s.toFixed(3);
}

// On a phone the whole room is a few centimetres tall, so you and the enemies are drawn bigger than you are.
// Only the picture: what hits what is the same on every screen. The smaller something is, the more it needs it;
// a boss is big enough already.
export function phoneSize(size) {
    return onTouch() ? 1 + 0.45 * Math.max(0, Math.min(1, (60 - size) / 30)) : 1;
}

// Draw what comes next bigger, around the middle of `who` (between a save and a restore)
export function drawBigger(ctx, who) {
    const k = phoneSize(who.size || 20);
    if (k === 1) return;
    ctx.translate(who.x, who.y);
    ctx.scale(k, k);
    ctx.translate(-who.x, -who.y);
}

// A scroll room (bigger than the window on purpose): drawn at the standard room's scale, with only a
// standard room's worth of it showing, centred where the standard room would be. That window follows
// `follow` (the player) about, stopping at the room's edges. The game draws the whole room as usual;
// the page only shows part of it, so nothing else has to know.
const BORDER_W = BORDER / 2;
let cam = null;
function showAround(canvas, follow) {
    const W = canvas.width, H = canvas.height, V = STANDARD_ROOM;
    const s = roomScale(V.width, V.height);
    const clamp = (v, half, max) => max <= half * 2 ? max / 2 : Math.max(half, Math.min(max - half, v));
    const want = { x: clamp(follow.x, V.width / 2, W), y: clamp(follow.y, V.height / 2, H) };
    // It catches up with you quickly, but not in a jolt (and jumps straight there in a new room)
    const fresh = !cam || cam.W !== W || cam.H !== H || !canvas.dataset.view;
    cam = fresh ? { ...want, W, H } : { x: cam.x + (want.x - cam.x) * 0.15, y: cam.y + (want.y - cam.y) * 0.15, W, H };
    const width = Math.round(W * s), height = Math.round(H * s);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.dataset.scale = s.toFixed(3);
    const left = BORDER_W + (cam.x - V.width / 2) * s, top = BORDER_W + (cam.y - V.height / 2) * s;
    const right = width + BORDER - (left + V.width * s), bottom = height + BORDER - (top + V.height * s);
    canvas.style.clipPath = `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px)`;
    canvas.style.transform = `translate(${(-(cam.x - W / 2) * s).toFixed(1)}px, ${(-(cam.y - H / 2) * s).toFixed(1)}px)`;
    canvas.dataset.view = [left, top, V.width * s, V.height * s].map(v => v.toFixed(1)).join(',');
    last = '';
}

// A squeeze room (ModifierEffects.js): the page shows only what is left of the room, so the room really is
// smaller on the screen, and the HUD (placed around viewRect) moves in with it.
// box: how far in each side is, in room units.
export function squeezeView(canvas, box, warp = 0) {
    if (!canvas || canvas.dataset.view) return; // (a scroll room has its own window)
    // The warp: a rippling distortion while it moves, as strong as the squeeze is fast
    const map = document.getElementById('squeeze-warp-map');
    if (map && warp > 0.5) {
        map.setAttribute('scale', Math.min(40, warp * 1.2).toFixed(1));
        document.getElementById('squeeze-warp-noise')?.setAttribute('seed', String(Math.floor(Date.now() / 60) % 100));
        if (canvas.style.filter !== 'url("#squeeze-warp")') canvas.style.filter = 'url("#squeeze-warp")';
    } else if (canvas.style.filter) canvas.style.filter = '';
    const on = box && (box.l || box.t || box.r || box.b);
    if (!on) {
        if (canvas.dataset.squeeze) { delete canvas.dataset.squeeze; canvas.style.clipPath = ''; }
        if (canvas.style.filter && !(warp > 0.5)) canvas.style.filter = '';
        return;
    }
    const s = Number(canvas.dataset.scale) || 1;
    const L = BORDER_W + box.l * s, T = BORDER_W + box.t * s, R = BORDER_W + box.r * s, B = BORDER_W + box.b * s;
    canvas.style.clipPath = `inset(${T.toFixed(1)}px ${R.toFixed(1)}px ${B.toFixed(1)}px ${L.toFixed(1)}px)`;
    const w = canvas.offsetWidth, h = canvas.offsetHeight;
    canvas.dataset.squeeze = [L - BORDER_W, T - BORDER_W, w - L - R + 2 * BORDER_W, h - T - B + 2 * BORDER_W].map(v => v.toFixed(1)).join(',');
}

// Where the room shows on the screen: the canvas, or the window onto it in a scroll room (or what is left
// of it in a squeeze room)
export function viewRect(canvas) {
    const r = canvas.getBoundingClientRect();
    const view = canvas.dataset.view || canvas.dataset.squeeze;
    if (!view) return r;
    const [left, top, width, height] = view.split(',').map(Number);
    return { left: r.left + left, top: r.top + top, width, height, right: r.left + left + width, bottom: r.top + top + height };
}

window.addEventListener('resize', () => { last = ''; });
