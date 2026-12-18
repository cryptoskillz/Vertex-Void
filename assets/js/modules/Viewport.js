// Fit the room to the window. A room is always the same size in game units on every screen (so a seed
// plays the same everywhere); only the picture is scaled. Every room up to the standard 1280x720 is drawn
// at one scale, worked out so the standard room fills the window beside the HUD. A bigger room (tall,
// wide, double) is scaled down further until it fits. It is worked out again when the window resizes.
export const STANDARD_ROOM = { width: 1280, height: 720 };
const HUD_SIDE = 230;  // the HUD card column left of the room (see layoutHud), kept on both sides so the room stays centred
const HUD_TOP = 70;    // the HUD chips above the room
const MARGIN = 16;
const BORDER = 8;      // the canvas's 4px border, both sides

let last = '';

// The scale the picture is drawn at for a room of w x h in a window of W x H
export function roomScale(w, h, W = window.innerWidth, H = window.innerHeight) {
    // Small windows (a laptop) give the side columns up and let the HUD tuck into the corner
    const side = W > 1100 ? HUD_SIDE : MARGIN;
    const availW = Math.max(200, W - 2 * side - BORDER), availH = Math.max(150, H - HUD_TOP - MARGIN - BORDER);
    const standard = Math.min(availW / STANDARD_ROOM.width, availH / STANDARD_ROOM.height);
    return Math.min(standard, availW / w, availH / h);
}

export function fitCanvas(canvas) {
    if (!canvas) return;
    const key = `${canvas.width}x${canvas.height}@${window.innerWidth}x${window.innerHeight}`;
    if (key === last) return;
    last = key;
    const s = roomScale(canvas.width, canvas.height);
    canvas.style.width = `${Math.round(canvas.width * s)}px`;
    canvas.style.height = `${Math.round(canvas.height * s)}px`;
    canvas.dataset.scale = s.toFixed(3);
}

window.addEventListener('resize', () => { last = ''; });
