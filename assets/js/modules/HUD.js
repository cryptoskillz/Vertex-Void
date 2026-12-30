// HUD.js - the game's on-screen display, built around what you have.
// Each piece (keys, bombs, ammo, shards, timers, streaks, minimap) stays hidden until you
// first have it. The first time a piece ever shows it gets a short "new piece" moment.
// The HUD sits next to the room: the stats card and minimap on its left, timers and
// streaks in one row above it. The debug tools are kept apart, on their own toggle.
import { viewRect } from './Viewport.js';
import { Globals } from './Globals.js';
import { on, EVENTS } from './Events.js';
import { Save, KEYS, getUnlockedIds, getUpgrades } from './Persistence.js';

// ---------- icons ----------
const svg = (body, view = '0 0 16 16') =>
    `<svg viewBox="${view}" width="16" height="16" aria-hidden="true">${body}</svg>`;
export const ICONS = {
    heart: svg('<path fill="currentColor" d="M8 14.5 1.6 8.2A3.9 3.9 0 0 1 8 3.3a3.9 3.9 0 0 1 6.4 4.9Z"/>'),
    gun: svg('<path fill="currentColor" d="M1 5h12v2h2v2h-2v1H8l-1 4H4l1-4H1Z"/>'),
    key: svg('<circle cx="5" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M8 7h7v2h-1.5v2.5h-2V9H8Z"/>'),
    shield: svg('<path fill="currentColor" d="M8 1 14 3.5V8c0 3.4-2.6 6-6 7-3.4-1-6-3.6-6-7V3.5Z"/>'),
    bomb: svg('<circle cx="7" cy="10" r="5" fill="currentColor"/><path d="M10 5.5 12 3.5" stroke="currentColor" stroke-width="1.6"/><circle cx="13" cy="2.8" r="1.4" fill="#f39c12"/>'),
};

// ---------- which pieces you have seen ----------
let seen = null;
const loadSeen = () => { if (!seen) seen = new Set(Save.json(KEYS.HUD_SEEN, [])); return seen; };
const markSeen = (piece) => {
    loadSeen();
    if (seen.has(piece)) return false;
    seen.add(piece);
    Save.set(KEYS.HUD_SEEN, [...seen]);
    return true;
};
export const hasSeen = (piece) => loadSeen().has(piece);
// After "New Game" wipes storage, forget the in-memory copy too
export const forgetSeen = () => { seen = null; };

const NEW_PIECE_MS = 2400;

// Show or hide one piece. Showing it animates it in; the first time ever it also gets the "new" moment.
// Pieces that come and go every room (speedy, ghost) never count as new after their first time.
export function setPiece(el, show, piece = el?.dataset?.piece) {
    if (!el) return;
    buildOnce();
    const shown = !el.classList.contains('hud-off') && el.dataset.hudInit === '1';
    if (show === shown) return;
    el.dataset.hudInit = '1';
    lastRect = '';
    if (!show) {
        el.classList.add('hud-off');
        el.classList.remove('hud-enter', 'hud-new');
        return;
    }
    el.classList.remove('hud-off');
    // restart the entry animation
    el.classList.remove('hud-enter');
    void el.offsetWidth;
    el.classList.add('hud-enter');
    if (piece && markSeen(piece)) {
        el.classList.add('hud-new');
        clearTimeout(el._hudNewTimer);
        el._hudNewTimer = setTimeout(() => el.classList.remove('hud-new'), NEW_PIECE_MS);
    }
}

// A short shake or bump on a piece whose number changed (restarts if it is already playing)
export function flashPiece(el, cls) {
    if (!el) return;
    el.classList.remove('hud-bump', 'hud-shake', 'hud-enter', 'hud-new');
    void el.offsetWidth;
    el.classList.add(cls);
    clearTimeout(el._flashTimer);
    el._flashTimer = setTimeout(() => el.classList.remove(cls), 600);
}

// ---------- small render helpers (they only touch the DOM when something changed) ----------
const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
const setHTML = (el, html) => { if (el && el._html !== html) { el._html = html; el.innerHTML = html; } };
const setFill = (bar, frac, color) => {
    if (!bar) return;
    const fill = bar.firstElementChild;
    const w = `${Math.round(Math.max(0, Math.min(1, frac)) * 1000) / 10}%`;
    if (fill.style.width !== w) fill.style.width = w;
    if (color && fill._color !== color) { fill._color = color; fill.style.background = color; }
};

// A row of icons: one per slot when there are few, otherwise one icon and a count
function iconRow(icon, have, max, color) {
    if (max > 0 && max <= 8) {
        let html = '';
        for (let i = 0; i < max; i++) html += `<span class="hud-slot${i < have ? ' on' : ''}" style="color:${color}">${icon}</span>`;
        return html;
    }
    return `<span class="hud-slot on" style="color:${color}">${icon}</span><span class="hud-count">${have}${max ? `<small>/${max}</small>` : ''}</span>`;
}

export const SHIELD_COLOUR = '#4fc3f7'; // when the shield doesn't say
const hpColor = (frac) => frac > 0.6 ? '#2ecc71' : frac > 0.3 ? '#f1c40f' : '#e74c3c';

// ---------- the stats card ----------
let built = false;
function buildOnce() {
    if (built) return;
    built = true;
    document.querySelectorAll('.hud-piece').forEach(el => { el.classList.add('hud-off'); el.dataset.hudInit = '1'; });
    const heart = document.querySelector('.hud-icon-heart');
    if (heart) heart.innerHTML = ICONS.heart;
    const gun = document.querySelector('.hud-icon-gun');
    if (gun) gun.innerHTML = ICONS.gun;
    const shield = document.querySelector('.hud-icon-shield');
    if (shield) shield.innerHTML = ICONS.shield;
}

export function renderStats({ show, bombColor }) {
    buildOnce();
    const panel = document.getElementById('stats-panel');
    setPiece(panel, show);
    if (!show) return;
    const p = Globals.player;
    const inv = p.inventory || {};

    setText(document.getElementById('roomName'), Globals.roomData?.name || '');

    // Health bar
    const frac = p.maxHp ? p.hp / p.maxHp : 0;
    setFill(document.getElementById('hp-bar'), frac, hpColor(frac));
    setText(document.getElementById('hp'), `${Math.ceil(p.hp)} / ${p.maxHp}`);
    document.getElementById('hp-bar')?.classList.toggle('hud-low', p.hp < 3);

    // Shield: its strength, once you have one
    const sh = p.shield;
    const hasShield = !!sh?.active;
    setPiece(panel.querySelector('[data-piece="shield"]'), hasShield);
    if (hasShield) {
        const max = sh.maxHp || 1, left = Math.max(0, sh.hp || 0);
        setFill(document.getElementById('shield-bar'), left / max, sh.colour || SHIELD_COLOUR);
        setText(document.getElementById('shield'), left > 0 ? `${Math.ceil(left)} / ${max}` : (sh.regenActive ? 'RECHARGING' : 'BROKEN'));
        document.getElementById('shield-bar')?.classList.toggle('hud-dim', left <= 0);
    }

    // Gun and ammo: the gun line once you have held a gun, the ammo bar once you have held one with limited ammo
    const hasGun = !!Globals.gun?.name;
    const gunLine = panel.querySelector('[data-piece="gun"]');
    setPiece(gunLine, hasGun || hasSeen('gun'));
    setText(document.getElementById('gun'), hasGun ? Globals.gun.name : 'no gun');
    gunLine?.classList.toggle('hud-dim', !hasGun);

    const mode = p.ammoMode;
    const limited = hasGun && mode && mode !== 'infinite';
    const ammoBar = document.getElementById('ammo-bar');
    setPiece(ammoBar, limited || (hasGun && hasSeen('ammo')));
    let ammoText = '∞', ammoFrac = 1;
    if (limited) {
        const mag = p.maxMag || 1;
        ammoFrac = p.ammo / mag;
        if (p.reloading) ammoText = 'RELOADING';
        else if (mode === 'reload') ammoText = `${Math.floor(p.ammo)} | ${p.reserveAmmo === Infinity ? '∞' : Math.max(0, Math.floor(p.reserveAmmo || 0))}`;
        else ammoText = `${Math.floor(p.ammo)} / ${mag}`;
    }
    ammoBar?.classList.toggle('hud-reloading', !!(limited && p.reloading));
    setFill(ammoBar, ammoFrac, '#2ecc71');
    setText(document.getElementById('ammo'), ammoText);

    // Keys and bombs as icons
    const keys = inv.keys || 0, maxKeys = inv.maxKeys || 5;
    setPiece(panel.querySelector('[data-piece="keys"]'), keys > 0 || hasSeen('keys'));
    setHTML(document.getElementById('keys'), iconRow(ICONS.key, keys, maxKeys, '#f1c40f'));

    const bombs = inv.bombs || 0, maxBombs = inv.maxBombs || 10;
    setPiece(panel.querySelector('[data-piece="bombs"]'), bombs > 0 || hasSeen('bombs'));
    setHTML(document.getElementById('bombs'), iconRow(ICONS.bomb, bombs, maxBombs, bombColor));

    // Shards
    const red = inv.redShards || 0, green = inv.greenShards || 0;
    setPiece(document.getElementById('shards-container'), red > 0 || green > 0 || hasSeen('shards'));
    setHTML(document.getElementById('red-shards'), `♦ ${red}<small>/${inv.maxRedShards || 500}</small>`);
    setHTML(document.getElementById('green-shards'), `◊ ${green}<small>/${inv.maxGreenShards || 100}</small>`);
}

// ---------- the minimap card follows the minimap ----------
export function renderMinimapCard() {
    const map = Globals.mapCanvas;
    const card = document.getElementById('minimap-card');
    if (!map || !card) return;
    setPiece(card, map.style.display !== 'none');
}

// ---------- the modifiers panel (an unlock): what your gun and you have picked up ----------
// Names come from the item files (gun modifiers) and the upgrade room (your upgrades)
let modNames = null;
async function loadModNames() {
    modNames = { gun: [], perk: {} };
    try {
        const get = async p => (await fetch(`json/${p}`)).json();
        const { items } = await get('rewards/items/manifest.json');
        await Promise.all(items.filter(id => id.startsWith('modifiers/bullets/')).map(async id => {
            const it = await get(`rewards/items/${id}.json`);
            if (it?.modifiers) modNames.gun.push({ name: it.name, key: JSON.stringify(it.modifiers) });
        }));
        const walk = o => {
            if (Array.isArray(o)) o.forEach(walk);
            else if (o && typeof o === 'object') {
                if (o.modify?.type === 'perk' && o.name) modNames.perk[o.modify.attr] = o.name;
                Object.values(o).forEach(walk);
            }
        };
        walk(await get('rooms/special/upgrade/room.json'));
    } catch (e) { /* no names: the panel shows what it can */ }
}

const chips = (list, empty) => list.length
    ? list.map(([name, n, accent]) => `<span style="--accent:${accent}">${name}${n > 1 ? `<b>x${n}</b>` : ''}</span>`).join('')
    : `<span class="hud-mods-none">${empty}</span>`;

export function renderModsCard() {
    const card = document.getElementById('mods-card');
    if (!card) return;
    const show = !!(Globals.gameData?.showModPanel || getUnlockedIds().includes('modpanel'));
    setPiece(card, show);
    if (!show) { renderLiveStats(); return; } // (still note where the run started, for the stats' changes)
    if (!modNames) { loadModNames(); return; }
    // Gun: each modifier picked up (they come with you to the next gun), counted
    const gun = new Map();
    (Globals.gun?.mods || []).forEach(m => {
        const key = JSON.stringify(m), found = modNames.gun.find(g => g.key === key);
        const name = (found?.name || Object.keys(m || {})[0] || '?').toUpperCase();
        gun.set(name, (gun.get(name) || 0) + 1);
    });
    // You: upgrades bought in the upgrade room (with their level), the shield and the 3D glasses
    const you = new Map();
    getUpgrades().filter(u => u.type === 'perk').forEach(u => {
        const name = (modNames.perk[u.attr] || u.attr).toUpperCase();
        you.set(name, (you.get(name) || 0) + 1);
    });
    const p = Globals.player || {};
    const extra = [];
    if (p.shield?.active) extra.push(['SHIELD', 1, '#3498db']);
    if (p['3dglasses']) extra.push(['3D GLASSES', 1, '#e74c3c']);
    const gunHtml = chips([...gun].map(([n, c]) => [n, c, '#9b59b6']), 'NONE YET');
    const youHtml = chips([...[...you].map(([n, c]) => [n, c, '#2ecc71']), ...extra], 'NONE YET');
    const gh = document.getElementById('mods-gun-head'), ghText = `${(Globals.gun?.name || 'GUN').toUpperCase()} MODIFIERS`;
    if (gh && gh.textContent !== ghText) gh.textContent = ghText;
    const g = document.getElementById('mods-gun'), y = document.getElementById('mods-player');
    if (g && g.innerHTML !== gunHtml) g.innerHTML = gunHtml;
    if (y && y.innerHTML !== youHtml) y.innerHTML = youHtml;
    const st = document.getElementById('mods-stats'), statsHtml = renderLiveStats();
    if (st && st.innerHTML !== statsHtml) st.innerHTML = statsHtml;
}

// Stats: where you are now, and how far that is from where the run started (upgrades, modifiers, and the
// room you are in, such as a large room growing you). `better` says which way is good: a lower fire delay
// is faster shooting, so it is shown as shots a second.
const LIVE_STATS = [
    ['SPEED',     () => Globals.player?.speed,                        v => v.toFixed(1)],
    ['SIZE',      () => Globals.player?.size,                         v => Math.round(v)],
    ['HEALTH',    () => Globals.player?.maxHp,                        v => Math.round(v)],
    ['DAMAGE',    () => Globals.gun?.Bullet?.damage ?? 1,             v => +v.toFixed(1)],
    ['FIRE RATE', () => 1 / (Globals.gun?.Bullet?.fireRate ?? 0.3),   v => `${v.toFixed(1)}/s`],
    ['RANGE',     () => Globals.gun?.Bullet?.range ?? 60,             v => Math.round(v)],
    ['SHOT SPEED',() => Globals.gun?.Bullet?.speed ?? 7,              v => v.toFixed(1)],
    ['SHOT SIZE', () => (Globals.gun?.Bullet?.size ?? 5) * (Globals.player?.normalSize ? Globals.player.size / Globals.player.normalSize : 1), v => +v.toFixed(1)],
];
let statBase = null;
on(EVENTS.NEW_RUN, () => { statBase = null; });
function renderLiveStats() {
    const now = LIVE_STATS.map(([, get]) => Number(get()));
    if (!statBase) {
        if (!Globals.player || Globals.gameState !== 1) return '';
        statBase = now.map((v, i) => i === 1 && Globals.player.normalSize ? Globals.player.normalSize : i === 7 ? (Globals.gun?.Bullet?.size ?? 5) : v);
    }
    return LIVE_STATS.map(([name, , show], i) => {
        const v = now[i], b = statBase[i];
        if (!Number.isFinite(v)) return '';
        const pct = b ? Math.round((v / b - 1) * 100) : 0;
        const delta = pct ? `<i class="${pct > 0 ? 'up' : 'down'}">${pct > 0 ? '+' : ''}${pct}%</i>` : '<i></i>';
        return `<span>${name}</span><b>${show(v)}</b>${delta}`;
    }).join('');
}

// ---------- placing the HUD next to the room ----------
let lastRect = '';
export function layoutHud() {
    const canvas = Globals.canvas;
    if (!canvas) return;
    const r = viewRect(canvas); // (in a scroll room, only part of the canvas shows)
    const key = `${r.left | 0},${r.top | 0},${r.width | 0},${r.height | 0},${window.innerWidth},${window.innerHeight}`;
    if (key === lastRect) return;
    lastRect = key;
    const side = document.getElementById('hud-side');
    const top = document.getElementById('hud-top');
    const touch = document.body.classList.contains('touch');
    const GAP = touch ? 3 : 14;
    const map = document.getElementById('minimap-card');
    if (map) map.style.cssText = '';
    if (side) side.style.width = '';
    if (touch && side) {
        // On a phone: small cards in the gaps either side of the room, clear of the notch. The minimap goes on
        // the right, under the pause button (Touch.js); the thumbs have the bottom corners.
        const inset = name => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
        const l = Math.max(4, inset('--safe-left')), rt = Math.max(4, inset('--safe-right'));
        side.style.left = `${l}px`;
        side.style.top = '6px';
        side.style.width = `${Math.max(84, Math.min(150, r.left - l - 6))}px`;
        if (map) map.style.cssText = `position:fixed; top:48px; right:${rt}px; width:${Math.max(64, Math.min(90, window.innerWidth - r.right - rt - 6))}px; box-sizing:border-box;`;
    } else if (side) {
        const w = side.offsetWidth || 220;
        // Left of the room; if there is no room for it there, tuck it into the corner
        const left = Math.max(8, r.left - GAP - w);
        side.style.left = `${left}px`;
        side.style.top = `${Math.max(8, r.top)}px`;
    }
    if (top) {
        // Anchored by its bottom edge, so it grows upwards (never down over the room) as chips arrive
        top.style.left = `${r.left + r.width / 2}px`;
        top.style.top = '';
        top.style.bottom = `${window.innerHeight - r.top + GAP}px`;
        // One row; if the window is too small for it, shrink it to fit the space above the room
        const w = top.scrollWidth || 1, h = top.scrollHeight || 1;
        const scale = Math.min(1, (window.innerWidth - 16) / w, Math.max(touch ? 0.4 : 0.5, (r.top - GAP - 2) / h));
        top.style.transform = `translateX(-50%) scale(${scale.toFixed(3)})`;
    }
    const logo = document.getElementById('hud-logo');
    if (logo) {
        // Top left, over the room's left edge, level with the top row; hidden if the row would cover it
        logo.style.left = `${Math.max(8, r.left)}px`;
        logo.style.bottom = `${window.innerHeight - r.top + GAP}px`;
        const fits = r.top - GAP > 30 && (!top || logo.getBoundingClientRect().right + 12 < top.getBoundingClientRect().left);
        logo.style.visibility = fits ? '' : 'hidden';
    }
}
window.addEventListener('resize', () => { lastRect = ''; layoutHud(); });

// Ghost mode: only the ghost timer, made big (see .hud-ghost-mode in style.css)
export function setGhostMode(on) {
    const ui = document.getElementById('ui');
    if (!ui || ui.classList.contains('hud-ghost-mode') === on) return;
    ui.classList.toggle('hud-ghost-mode', on);
    lastRect = '';
}

// ---------- debug tools: their own toggle, apart from the game HUD ----------
const DEBUG_KEY = 'vv_debug_visible';

// Debug tools are offered when game.json turns the debug window on
export const debugAllowed = () => !!(Globals.gameData?.showDebugWindow ?? Globals.gameData?.debug?.windowEnabled);

export function debugVisible() {
    const saved = Save.str(DEBUG_KEY);
    return saved === null ? false : saved === '1';
}

export function applyDebugVisibility(visible = debugVisible()) {
    const panel = document.getElementById('debug-panel');
    const logEl = document.getElementById('debug-log');
    const btn = document.getElementById('debug-toggle');
    const allowed = debugAllowed();
    if (btn) {
        btn.style.display = allowed ? 'block' : 'none';
        btn.classList.toggle('on', visible);
    }
    const show = allowed && visible;
    if (panel) panel.style.display = show ? 'flex' : 'none';
    // The on-screen log keeps its own setting, but only shows with the debug tools
    const wantsLog = !!Globals.gameData?.debug?.log;
    if (logEl) logEl.style.display = show && wantsLog ? 'block' : 'none';
    return show;
}

// Door hitbox outlines (magenta / purple): their own switch in the debug menu, off until you turn them on
const DOORS_KEY = 'vv_debug_doors';
let doorOutlines = null;
export const doorOutlinesOn = () => (doorOutlines ??= Save.str(DOORS_KEY) === '1');
export function toggleDoorOutlines() {
    doorOutlines = !doorOutlinesOn();
    Save.set(DOORS_KEY, doorOutlines ? '1' : '0');
    return doorOutlines;
}

let onDebugShown = null;
export function setDebugRenderer(fn) { onDebugShown = fn; }

export function toggleDebug() {
    if (!debugAllowed()) return false;
    const next = !debugVisible();
    Save.set(DEBUG_KEY, next ? '1' : '0');
    const shown = applyDebugVisibility(next);
    if (shown && onDebugShown) onDebugShown();
    return shown;
}

const wireDebugButton = () => document.getElementById('debug-toggle')?.addEventListener('click', (e) => {
    toggleDebug();
    e.currentTarget.blur();
    Globals.canvas?.focus();
});
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireDebugButton);
else wireDebugButton();
