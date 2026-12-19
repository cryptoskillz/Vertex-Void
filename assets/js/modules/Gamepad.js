// Gamepad.js - play, and get round the menus, with a joypad (the browser's Gamepad API).
//
// The pad pretends to be the keyboard: while a stick or button is held it holds the matching key
// down (a real keydown on press, keyup on release), so everything the keyboard does (backwards
// rooms, the ghost answering P, chests, the bank) works the same with a pad, with no game code
// knowing about pads. Which key a button holds depends on where you are:
//
//   PLAY      left stick / d-pad move (WASD), right stick aims and shoots (arrows),
//             A use (Space), B / RB / RT bomb (B), START / SELECT pause (P)
//   TITLE     A / START start (Enter), left / right pick a character, SELECT delete save (N),
//             Y Permanence (5), LB music (7), RB sound (8)
//   a menu    (pause, game over, win, bank, portal, delete save): the d-pad or left stick moves a
//             highlight over the menu's buttons and A presses it. B (or START when paused) backs
//             out: Continue, Cancel or Close. In the bank, up and down change the amount.
//
// The debug tools stay keyboard only.

import { Globals } from './Globals.js';
import { STATES } from './Constants.js';
import { permanenceUnlocked } from './Permanence.js';
import { updateWelcomeScreen } from './UI.js';
import { on, EVENTS } from './Events.js';
import { padButton } from './Utils.js';

// The "standard" layout every browser maps pads to, by position (Xbox names: A at the bottom). A Nintendo
// pad has A on the right and B at the bottom, so its buttons are swapped (see padStyle) and A always means
// the button marked A. On a PlayStation pad A is the cross.
const B = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, SELECT: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEAD = 0.4;           // a stick this far over counts
const AIM_DEAD = 0.5;       // the aiming stick a little further, so a resting thumb doesn't fire
const REPEAT_AFTER = 400;   // menu: a held direction starts repeating after this (ms)
const REPEAT_EVERY = 150;

// Menus the pad can move round, top one first (the debug panel is left out on purpose)
const MENUS = ['custom-refresh-modal', 'newGameModal', 'portalWarningModal', 'bankModal', 'overlay'];
const BACK_OUT = /continue|cancel|close/i; // the button B presses in a menu

const KEY_NAMES = { Space: ' ', Enter: 'Enter', Escape: 'Escape', ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight' };
const keyName = code => KEY_NAMES[code] || (code.startsWith('Key') ? code.slice(3).toLowerCase() : code.startsWith('Digit') ? code.slice(5) : code);

const held = new Set();     // the keys the pad is holding down
let prevButtons = [];       // last frame's buttons, to see presses
let menuState = { el: null, idx: 0, dir: null, since: 0, last: 0 };
let activePad = null;       // the pad last used, for rumble
let lastMode = null;        // 'menu', or the game state, last frame
let swallow = new Set();    // buttons held when the screen changed: ignored until let go, so the A that
                            // pressed Continue doesn't also press Space in the room

const send = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: keyName(code), bubbles: true }));

// Hold exactly these keys: press the new ones, let go of the rest
function holdOnly(want) {
    for (const code of [...held]) if (!want.has(code)) { held.delete(code); send('keyup', code); }
    for (const code of want) if (!held.has(code)) { held.add(code); send('keydown', code); }
}

const visible = el => !!el && (el.checkVisibility ? el.checkVisibility() : el.getClientRects().length > 0);

// The menu on screen now, with its buttons, or null
function activeMenu() {
    for (const id of MENUS) {
        const el = document.getElementById(id);
        if (!visible(el)) continue;
        const buttons = [...el.querySelectorAll('button')].filter(visible);
        if (buttons.length) return { el, buttons };
    }
    return null;
}

// What kind of pad, from the name the browser gives it (Nintendo's USB vendor id is 057e, Sony's 054c)
export function padStyle(id = '') {
    if (/nintendo|pro controller|joy-?con|057e/i.test(id)) return 'nintendo';
    if (/playstation|dualshock|dualsense|wireless controller|054c/i.test(id)) return 'playstation';
    return 'xbox';
}
const NINTENDO_SWAP = { 0: 1, 1: 0, 2: 3, 3: 2 }; // A<->B, X<->Y

// Read every pad into one: any pad can play
function readPads() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected);
    if (!pads.length) return null;
    const buttons = [], axes = [0, 0, 0, 0];
    for (const p of pads) {
        const swap = padStyle(p.id) === 'nintendo' ? NINTENDO_SWAP : {};
        p.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) buttons[swap[i] ?? i] = true; });
        p.axes.slice(0, 4).forEach((v, i) => { if (Math.abs(v) > Math.abs(axes[i])) axes[i] = v; });
        if (p.buttons.some(b => b.pressed) || p.axes.some(v => Math.abs(v) > DEAD)) {
            activePad = p.index;
            usePad(padStyle(p.id));
        }
    }
    return { buttons, axes };
}

// Prompts name the pad's buttons while the pad is what you last used, and the keys again once you type
function usePad(style) {
    if (Globals.usingPad && Globals.padStyle === style) return;
    Globals.usingPad = true;
    Globals.padStyle = style;
    if (Globals.gameState === STATES.START && Globals.availablePlayers?.length) updateWelcomeScreen();
}

// Left stick and d-pad together, as up/down/left/right
function moveDirs({ buttons, axes }) {
    return {
        up: buttons[B.UP] || axes[1] < -DEAD,
        down: buttons[B.DOWN] || axes[1] > DEAD,
        left: buttons[B.LEFT] || axes[0] < -DEAD,
        right: buttons[B.RIGHT] || axes[0] > DEAD,
    };
}

// The right stick, one direction only (whichever way it is pushed most), as an arrow key
function aimKey(axes) {
    const [x, y] = [axes[2], axes[3]];
    if (Math.hypot(x, y) < AIM_DEAD) return null;
    return Math.abs(x) > Math.abs(y) ? (x > 0 ? 'ArrowRight' : 'ArrowLeft') : (y > 0 ? 'ArrowDown' : 'ArrowUp');
}

function playKeys(pad) {
    const want = new Set(), d = moveDirs(pad), b = pad.buttons;
    if (d.up) want.add('KeyW');
    if (d.down) want.add('KeyS');
    if (d.left) want.add('KeyA');
    if (d.right) want.add('KeyD');
    const aim = aimKey(pad.axes);
    if (aim) want.add(aim);
    if (b[B.A]) want.add('Space');
    if (b[B.B] || b[B.RB] || b[B.RT]) want.add('KeyB');
    if (b[B.START] || b[B.SELECT]) want.add('KeyP');
    return want;
}

function titleKeys(pad) {
    const want = new Set(), d = moveDirs(pad), b = pad.buttons;
    if (Globals.isNewGameModalOpen) return want; // its buttons are a menu
    if (d.left) want.add('ArrowLeft');
    else if (d.right) want.add('ArrowRight');
    if (b[B.A] || b[B.START]) want.add('Enter');
    if (b[B.SELECT]) want.add('KeyN');
    if (b[B.Y] && permanenceUnlocked()) want.add('Digit5'); // without Permanence, 5 would start the game
    if (b[B.LB]) want.add('Digit7');
    if (b[B.RB]) want.add('Digit8');
    return want;
}

// Anything else (credits, the unlock screen): A or START is Enter
function otherKeys(pad) {
    const want = new Set();
    if (pad.buttons[B.A] || pad.buttons[B.START]) want.add('Enter');
    return want;
}

// --- Menus: a highlight over the buttons ---
function defaultButton(el, buttons) {
    if (el.id === 'newGameModal') return buttons.length - 1; // Continue, never Delete
    const cont = buttons.findIndex(b => b.id === 'continueBtn');
    return cont >= 0 ? cont : 0;
}

function highlight(buttons, idx) {
    document.querySelectorAll('.pad-focus').forEach(b => b.classList.remove('pad-focus'));
    buttons[idx]?.classList.add('pad-focus');
}

function clearHighlight() {
    document.querySelectorAll('.pad-focus').forEach(b => b.classList.remove('pad-focus'));
    menuState.el = null;
}

// Which way the pad is pointing, with key-repeat while held
function menuStep(dirs, now) {
    const dir = dirs.up ? 'up' : dirs.down ? 'down' : dirs.left ? 'left' : dirs.right ? 'right' : null;
    if (dir !== menuState.dir) {
        menuState.dir = dir; menuState.since = now; menuState.last = now;
        return dir;
    }
    if (dir && now - menuState.since > REPEAT_AFTER && now - menuState.last > REPEAT_EVERY) {
        menuState.last = now;
        return dir;
    }
    return null;
}

function driveMenu(menu, pad, pressed, now) {
    const { el, buttons } = menu;
    if (menuState.el !== el) { menuState.el = el; menuState.idx = defaultButton(el, buttons); }
    menuState.idx = Math.min(menuState.idx, buttons.length - 1);

    const step = menuStep(moveDirs(pad), now);
    if (step && el.id === 'bankModal' && (step === 'up' || step === 'down')) {
        const input = document.getElementById('bankAmount');
        if (input) input.value = Math.max(1, (parseInt(input.value, 10) || 0) + (step === 'up' ? 1 : -1));
    } else if (step) {
        const by = step === 'left' || step === 'up' ? -1 : 1;
        menuState.idx = (menuState.idx + by + buttons.length) % buttons.length;
    }
    highlight(buttons, menuState.idx);

    if (pressed(B.A)) { buttons[menuState.idx].click(); return; }
    if (pressed(B.B) || (pressed(B.START) && Globals.gameState === STATES.GAMEMENU)) {
        buttons.find(b => BACK_OUT.test(b.textContent))?.click();
    }
}

function frame() {
    requestAnimationFrame(frame);
    const pad = readPads();
    if (!pad) { if (held.size) holdOnly(new Set()); prevButtons = []; return; }

    const now = performance.now();
    const menu = activeMenu();
    const mode = menu ? 'menu' : Globals.gameState;
    if (mode !== lastMode) { swallow = new Set(pad.buttons.flatMap((b, i) => b ? [i] : [])); lastMode = mode; }
    for (const i of [...swallow]) { if (pad.buttons[i]) pad.buttons[i] = false; else swallow.delete(i); }
    const pressed = i => pad.buttons[i] && !prevButtons[i];

    if (menu) {
        holdOnly(new Set()); // let go of everything held in play
        driveMenu(menu, pad, pressed, now);
    } else {
        if (menuState.el) clearHighlight();
        menuState.dir = null;
        const state = Globals.gameState;
        holdOnly(state === STATES.PLAY ? playKeys(pad) : state === STATES.START ? titleKeys(pad) : otherKeys(pad));
    }
    prevButtons = pad.buttons;
}

function setConnected() {
    const any = [...(navigator.getGamepads?.() || [])].some(p => p && p.connected);
    if (any === !!Globals.padConnected) return;
    Globals.padConnected = any;
    if (Globals.gameState === STATES.START && Globals.availablePlayers?.length) updateWelcomeScreen();
}

let started = false;
export function setupGamepad() {
    if (started || !navigator.getGamepads) return;
    started = true;
    window.addEventListener('gamepadconnected', setConnected);
    window.addEventListener('gamepaddisconnected', setConnected);
    // A real key press (not one the pad made) puts the prompts back to keys
    window.addEventListener('keydown', e => {
        if (!e.isTrusted || !Globals.usingPad) return;
        Globals.usingPad = false;
        if (Globals.gameState === STATES.START && Globals.availablePlayers?.length) updateWelcomeScreen();
    });
    setConnected();
    // A short buzz when you get hurt
    on(EVENTS.PLAYER_HURT, () => {
        const p = activePad !== null && navigator.getGamepads()[activePad];
        p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 160, strongMagnitude: 0.7, weakMagnitude: 0.4 }).catch(() => { });
    });
    requestAnimationFrame(frame);
}
