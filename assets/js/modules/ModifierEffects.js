// What room modifiers do while you play (the list of them is in RoomModifiers.js)
import { Globals } from './Globals.js';
import { log, showBanner, spawnFloatingText } from './Utils.js';
import { freeSpot, isBlocked, isBoxy } from './Obstacles.js';
import { speedGoalFor } from './Rewards.js';
import { setWave, waveAmount } from './Wave.js';
import { MODIFIERS, modifierDoes, roomModifier } from './RoomModifiers.js';
import { perkLevel } from './Perks.js';

let room = null;      // the room the state below belongs to
let banner = null;    // waiting to be shown
let played = 0;       // ms played in it since the freeze ended (pausing doesn't count)
let lastFrame = 0;
let squeezed = false; // the walls are in because of a squeeze room, not the ghost
let shown = null;      // the modifier last seen in this room (the ghost can bring one in part way through)

const SQUEEZE_MIN = 120; // the player dies when the space left is this narrow

// How long a squeeze room takes to close: three times its speedy goal, at least 40 seconds
const squeezeTime = () => Math.max(40000, 3 * speedGoalFor(Globals.roomData));

const LARGE_MAX = 45;      // radius: the ring layout's gaps are 100 wide, so the player can always get through
const LARGE_TIME = 15000;  // ms to get there: fast at first, so you see it happen, then slower and slower

// Player size in a large room. The normal size is kept on the player while they are bigger.
function setSize(size) {
    const p = Globals.player;
    if (!p) return;
    const normal = p.normalSize ?? p.size;
    if (size > normal) { p.normalSize = normal; p.size = size; }
    else if (p.normalSize !== undefined) { p.size = normal; delete p.normalSize; }
}

function updateLarge() {
    const normal = Globals.player.normalSize ?? Globals.player.size;
    const left = 1 - Math.min(1, played / LARGE_TIME);
    setSize(normal + (LARGE_MAX - normal) * (1 - left * left));
}

const TURN_TIME = 45000; // ms for a full turn
let angle = 0;           // degrees the room is turned by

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

// Put everything back to normal when leaving a room
export function endModifier() {
    setSize(0);
    setAngle(0);
    setSway(0);
    setWave(0);
    if (squeezed) Globals.roomShrinkSize = 0;
    squeezed = false;
    room = null;
    shown = null;
}

function updateSqueeze() {
    const most = (Math.min(Globals.canvas.width, Globals.canvas.height) - SQUEEZE_MIN) / 2;
    squeezed = true;
    // (the ghost closes the walls too: whichever is further in wins)
    Globals.roomShrinkSize = Math.max(Globals.roomShrinkSize || 0, most * Math.min(1, played / squeezeTime()));
    pushInside();
    if (Globals.roomShrinkSize >= most && Globals.player.hp > 0 && !Globals.player.invuln && !Globals.gameData.debug?.godMode) {
        log("Crushed by the walls");
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "CRUSHED!", "#e74c3c");
        Globals.player.hp = 0; // the update loop takes it from here
    }
}

// Keep the player and the enemies between the moving walls. Obstacles stay put and are swallowed, so
// anything caught between one and a wall hops to the nearest free spot.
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
        // Cleared rooms are back to normal, except that the controls stay reversed
        banner = modifier && (modifier === 'backwards' || !room.cleared) ? MODIFIERS[modifier].banner : null;
        if (modifier === 'backwards' && perkLevel('unconfused')) banner = "CAN'T BE CONFUSED"; // the upgrade
        shown = modifier;
    }
    // The ghost brought a twist in with her
    if (modifier !== shown) {
        if (modifier && modifier === room.ghostModifier) { banner = MODIFIERS[modifier].banner; played = 0; }
        shown = modifier;
    }
    const ghostTwist = !!modifier && modifier === room.ghostModifier;
    // Wait for any other banner (a key bonus) to finish
    if (banner && Globals.elements.perfect?.style.display !== 'block') {
        showBanner(banner);
        banner = null;
    }

    const active = (!room.cleared || ghostTwist) && now >= (Globals.roomFreezeUntil || 0);
    if (active) played += Math.max(0, Math.min(100, now - lastFrame));
    lastFrame = now;

    if (modifierDoes('squeeze', modifier) && active) updateSqueeze();
    else if (squeezed) {
        // Beaten: the walls slide back
        Globals.roomShrinkSize = Math.max(0, Globals.roomShrinkSize - 4);
        if (!Globals.roomShrinkSize) squeezed = false;
    }

    if (modifierDoes('rotate', modifier) && active) updateRotate();
    else if (angle && room.cleared) {
        // Beaten: it swings back upright, whichever way is shorter
        const left = angle > 180 ? angle - 360 : angle;
        setAngle(Math.abs(left) <= 4 ? 0 : left - Math.sign(left) * 4, Math.min(1, Math.abs(left) / 45));
    }

    if (modifier === 'wobble' && active) setSway(Math.min(1, sway + 0.02));
    else if (sway && room.cleared) setSway(Math.max(0, sway - 0.02)); // beaten: it settles down

    if (modifier === 'wave' && active) setWave(waveAmount() + 0.02);
    else if (waveAmount() && room.cleared) setWave(waveAmount() - 0.02); // beaten: flat again

    if (modifier === 'large' && active) updateLarge();
    else if (Globals.player.normalSize !== undefined && room.cleared) setSize(Globals.player.size - 1); // beaten
}

export const isSqueezing = () => squeezed;
