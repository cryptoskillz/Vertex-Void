// Gamepad.js - play, and get round the menus, with a joypad (the browser's Gamepad API).
//
// The pad pretends to be the keyboard: while a stick or button is held it holds the matching key
// down (a real keydown on press, keyup on release), so everything the keyboard does (backwards
// rooms, the ghost answering P, chests, the bank) works the same with a pad, with no game code
// knowing about pads. Which key a button holds depends on where you are:
//
//   PLAY      left stick / d-pad move (WASD), right stick aims and shoots 8 ways (arrows),
//             A use (Space), B / RB / RT bomb (B), START / SELECT pause (P)
//   TITLE     A / START start (Enter), left / right pick a character, SELECT delete save (N),
//             Y Permanence (5), LB music (7), RB sound (8)
//   a menu    (pause, game over, win, bank, portal, delete save): the d-pad or left stick moves a
//             highlight over the menu's buttons and A presses it. B (or START when paused) backs
//             out: Continue, Cancel or Close. In the bank, up and down change the amount.
//
// The pad rumbles when you're hit, at anything that shakes the screen (bombs, bosses), with a gun's recoil,
// when the ghost appears (and when the Keeper's KWATZ warns you she's coming), and when a boss or you die. With Secret Sense (an upgrade) it knocks twice in a room
// that hides a secret wall (SecretSense.js).
//
// The touch controls (Touch.js) are read here as one more pad, with no highlight in menus: you tap the buttons.
//
// The debug tools stay keyboard only.

import { Globals } from './Globals.js';
import { STATES } from './Constants.js';
import { permanenceUnlocked } from './Permanence.js';
import { updateWelcomeScreen } from './UI.js';
import { on, EVENTS } from './Events.js';
import { padButton } from './Utils.js';
import { setupTouch, touchPad, touching } from './Touch.js';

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

// Buttons name their keys, "Replay Level (0)", "CONTINUE (Enter)". On a pad you pick them with the d-pad and A,
// so the keys go while the pad is what you last used, and come back once you type. Every button on every screen
// (menus, the unlock screen, the portal warning...), not only the menu the pad is in, and it swaps live.
const HINT = /\s*\(([A-Za-z0-9]{1,6})\)\s*$|^\s*\(([A-Za-z0-9]{1,6})\)\s*/; // "Continue (Enter)", "(D) DELETE"
const HINTED = 'button, #unlock-ok-btn, [data-key-hint]';
export function keyHints(root = document) {
    for (const b of root.querySelectorAll(HINTED)) {
        if (b.children.length) continue; // (only plain labels: a button with markup inside keeps it)
        const text = b.textContent.trim();
        if (Globals.usingPad && HINT.test(text)) { b.dataset.keyLabel = text; b.dataset.padLabel = text.replace(HINT, '').replace(/\s+/g, ' ').trim(); b.textContent = b.dataset.padLabel; }
        else if (!Globals.usingPad && b.dataset.keyLabel) {
            if (text === b.dataset.padLabel) b.textContent = b.dataset.keyLabel; // (unless the game has changed it since)
            delete b.dataset.keyLabel; delete b.dataset.padLabel;
        }
    }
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
    const thumbs = touchPad();
    if (!pads.length && !thumbs) return null;
    const buttons = thumbs?.buttons || [], axes = thumbs?.axes || [0, 0, 0, 0];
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
    touchLayout();
    if (Globals.gameState === STATES.START && Globals.availablePlayers?.length) updateWelcomeScreen();
}

// The phone layout, while the touch controls are in use
function touchLayout() {
    const on = touching();
    if (document.body.classList.contains('touch') === on) return;
    document.body.classList.toggle('touch', on);
    window.dispatchEvent(new Event('resize')); // fit the room and the HUD again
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

// The right stick as arrow keys, 8 ways: pushed between two directions it holds both arrows (a diagonal shot)
function aimKeys(axes) {
    const [x, y] = [axes[2], axes[3]];
    if (Math.hypot(x, y) < AIM_DEAD) return [];
    const sector = Math.round(Math.atan2(y, x) / (Math.PI / 4)); // -4..4, 0 = right, 2 = down
    const dx = [1, 1, 0, -1, -1, -1, 0, 1][(sector + 8) % 8], dy = [0, 1, 1, 1, 0, -1, -1, -1][(sector + 8) % 8];
    return [dx > 0 && 'ArrowRight', dx < 0 && 'ArrowLeft', dy > 0 && 'ArrowDown', dy < 0 && 'ArrowUp'].filter(Boolean);
}

function playKeys(pad) {
    const want = new Set(), d = moveDirs(pad), b = pad.buttons;
    if (d.up) want.add('KeyW');
    if (d.down) want.add('KeyS');
    if (d.left) want.add('KeyA');
    if (d.right) want.add('KeyD');
    aimKeys(pad.axes).forEach(k => want.add(k));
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

// --- Rumble ---
// Both motors, 0..1: strong is the big slow one (thumps), weak the small fast one (buzz). A weaker rumble
// doesn't cut a stronger one short. Only while you're playing with a pad.
let rumbleUntil = 0, rumbleStrength = 0;
export function rumble(strong, weak, ms) {
    if (!Globals.usingPad || (activePad === null && !touching())) return;
    const now = performance.now(), strength = Math.max(strong, weak);
    if (now < rumbleUntil && strength < rumbleStrength) return;
    if (touching()) { // a phone's one motor is on or off (iPhones don't let a page use it)
        if (!navigator.vibrate || !navigator.userActivation?.hasBeenActive) return;
        rumbleUntil = now + ms; rumbleStrength = strength;
        navigator.vibrate(Math.round(Math.min(300, ms) * Math.min(1, 0.3 + strength * 0.7)));
        return;
    }
    const pad = navigator.getGamepads?.()[activePad];
    const actuator = pad?.vibrationActuator;
    if (!actuator?.playEffect) return;
    rumbleUntil = now + ms; rumbleStrength = strength;
    actuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => { });
}

// Anything that shakes the screen rumbles as hard and as long: bombs, boss stomps and charges, enemies that
// shake the room, the Transformer, THWACK. And a gun with recoil (the shotgun, the ghost gun) kicks with every shot.
// A shake that is kept going (set again every frame, like a charging boss) rumbles once, not all along:
// only a new shake (the last one over) or a harder one rumbles.
let lastShake = 0, lastShakePower = 0, lastShot = 0;
function watchShakes() {
    const shake = Globals.screenShake, now = Date.now();
    if (shake && shake.endAt > lastShake && shake.endAt > now && shake.power > 0) {
        const fresh = lastShake < now || shake.power > lastShakePower;
        if (fresh) {
            const p = Math.min(1, shake.power / 20);
            rumble(p, Math.min(1, p * 0.8 + 0.2), Math.min(700, shake.endAt - now));
        }
        lastShakePower = fresh ? shake.power : Math.max(lastShakePower, shake.power);
    }
    lastShake = Math.max(lastShake, shake?.endAt || 0);

    const shot = Globals.player?.lastShot || 0, recoil = Number(Globals.gun?.Bullet?.recoil) || 0;
    if (shot > lastShot && recoil > 0 && Globals.gameState === STATES.PLAY) rumble(Math.min(1, recoil * 0.15), Math.min(1, recoil * 0.1), 60 + recoil * 15);
    lastShot = shot;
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
    watchShakes();
    if (Globals.usingPad || document.querySelector('[data-key-label]')) keyHints();
    if (!pad) { if (held.size) holdOnly(new Set()); prevButtons = []; return; }

    const now = performance.now();
    const menu = activeMenu();
    const mode = menu ? 'menu' : Globals.gameState;
    if (mode !== lastMode) { swallow = new Set(pad.buttons.flatMap((b, i) => b ? [i] : [])); lastMode = mode; }
    for (const i of [...swallow]) { if (pad.buttons[i]) pad.buttons[i] = false; else swallow.delete(i); }
    const pressed = i => pad.buttons[i] && !prevButtons[i];

    if (menu) {
        holdOnly(new Set()); // let go of everything held in play
        if (!touching()) driveMenu(menu, pad, pressed, now);
        else if (menuState.el) clearHighlight();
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
    if (started) return;
    started = true;
    window.addEventListener('gamepadconnected', setConnected);
    window.addEventListener('gamepaddisconnected', setConnected);
    // A real key press (not one the pad made) puts the prompts back to keys
    window.addEventListener('keydown', e => {
        if (!e.isTrusted || !Globals.usingPad) return;
        // Not Shift, Cmd and the like on their own, or a shortcut (Cmd+Shift+4 to take a screenshot of the pad's menu)
        if (/^(Shift|Control|Alt|Meta|OS|CapsLock|Fn)/.test(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
        if (touching() && e.target.tagName === 'INPUT') return; // the phone's own keyboard
        Globals.usingPad = false;
        touchLayout();
        if (Globals.gameState === STATES.START && Globals.availablePlayers?.length) updateWelcomeScreen();
    });
    setConnected();
    setupTouch(usePad);
    // Moments that rumble (see also watchShakes: everything that shakes the screen)
    on(EVENTS.PLAYER_HURT, () => rumble(0.7, 0.5, 180));
    on(EVENTS.PLAYER_DIED, () => rumble(1, 1, 700));
    // Nothing of its own for the ghost coming: the pad rumbles when the Keeper warns you ("KWATZ! do not
    // stay"), as his KWATZ shakes the screen, and not before
    on(EVENTS.GHOST_APPEARED, () => rumble(0.6, 0.9, 900));      // a long shudder
    on(EVENTS.BOSS_KILLED, () => rumble(1, 0.8, 600));
    on(EVENTS.LEVEL_COMPLETE, () => rumble(0.3, 0.6, 300));
    // (Secret Sense knocks too: SecretSense.js)
    requestAnimationFrame(frame);
}
