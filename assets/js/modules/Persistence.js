// Persistence.js - everything the game saves between page loads.
// Game code imports save helpers from here. The raw key/value layer lives in
// Storage.js (re-exported below) so Globals.js can use it without an import cycle.
//
// Loadout: the single source of truth for the equipped gun and bomb.
//
// Globals.gun / Globals.bomb hold the full item configs (including picked-up modifiers).
// An item's id ("peashooter", "360", "normal") is always derived from its config's
// `location`, never stored separately.
//
// localStorage keys:
//   vv_loadout             -> { gun, bomb }  the current run's loadout
//   vv_loadout_checkpoint  -> { gun, bomb }  what a death / main menu / new run resets to
import { Globals } from './Globals.js';
import { JSON_PATHS } from './Constants.js';
import { log } from './Utils.js';
import { Save, KEYS } from './Storage.js';
import { addGunUpgrades, withoutGunUpgrades } from './Permanence.js';

export * from './Storage.js';

export const LOADOUT_KEY = KEYS.LOADOUT;
export const CHECKPOINT_KEY = KEYS.LOADOUT_CHECKPOINT;

// Old per-field keys (before Dec 2026). Read once for migration, then removed.
const LEGACY = {
    current: { gun: 'current_gun_config', bomb: 'current_bomb_config', ids: ['current_gun', 'current_bomb'] },
    checkpoint: { gun: 'base_gun_config', bomb: 'base_bomb_config', ids: ['base_gun', 'base_bomb'] },
};

const ITEM_DIRS = { gun: 'guns/player', bomb: 'bombs' };

const clone = (o) => (o ? JSON.parse(JSON.stringify(o)) : null);

// A config counts as a real item only if it has content (Globals.gun = { Bullet: { NoBullets } } means "no gun")
export function isRealGun(cfg) {
    return !!cfg && Object.keys(cfg).length > 0 && !cfg.Bullet?.NoBullets;
}
export function isRealBomb(cfg) {
    return !!cfg && Object.keys(cfg).length > 0;
}

// "rewards/items/guns/player/360.json" -> "360"
export function itemId(cfg) {
    if (!cfg) return null;
    const loc = cfg.location || '';
    if (loc.includes('/')) return loc.split('/').pop().replace('.json', '');
    return cfg.name || null;
}

export const gunId = () => (isRealGun(Globals.gun) ? itemId(Globals.gun) : null);
export const bombId = () => (isRealBomb(Globals.bomb) ? itemId(Globals.bomb) : null);

const readJSON = (key) => Save.json(key, null);

function read(key, legacy) {
    const stored = readJSON(key);
    if (stored) return { gun: stored.gun || null, bomb: stored.bomb || null };

    // Migrate old saves
    const gun = readJSON(legacy.gun);
    const bomb = readJSON(legacy.bomb);
    if (gun || bomb) {
        const migrated = { gun: isRealGun(gun) ? gun : null, bomb: isRealBomb(bomb) ? bomb : null };
        Save.set(key, migrated);
        log(`Migrated legacy loadout into ${key}`);
    }
    [legacy.gun, legacy.bomb, ...legacy.ids].forEach(Save.remove);
    return gun || bomb ? { gun: isRealGun(gun) ? gun : null, bomb: isRealBomb(bomb) ? bomb : null } : { gun: null, bomb: null };
}

// --- Current run ---
export function loadLoadout() {
    return read(LOADOUT_KEY, LEGACY.current);
}

export function saveLoadout() {
    const data = {
        gun: isRealGun(Globals.gun) ? withoutGunUpgrades(clone(Globals.gun)) : null,
        bomb: isRealBomb(Globals.bomb) ? clone(Globals.bomb) : null,
    };
    Save.set(LOADOUT_KEY, data);
}

export function clearLoadout() {
    Save.remove(LOADOUT_KEY);
}

// --- Checkpoint (what you get back after a death / main menu) ---
export function loadCheckpoint() {
    return read(CHECKPOINT_KEY, LEGACY.checkpoint);
}

// Save the current loadout as the checkpoint.
// onlyMissing: keep anything already checkpointed and just fill empty slots (first gun/bomb of a run).
export function saveCheckpoint({ onlyMissing = false } = {}) {
    const existing = onlyMissing ? loadCheckpoint() : { gun: null, bomb: null };
    const data = {
        gun: existing.gun || (isRealGun(Globals.gun) ? withoutGunUpgrades(clone(Globals.gun)) : null),
        bomb: existing.bomb || (isRealBomb(Globals.bomb) ? clone(Globals.bomb) : null),
    };
    Save.set(CHECKPOINT_KEY, data);
}

// Make the checkpoint the current loadout again (used on death, main menu, game complete)
export function restoreCheckpoint() {
    const cp = loadCheckpoint();
    if (cp.gun || cp.bomb) Save.set(LOADOUT_KEY, cp);
    else clearLoadout();
    log('Loadout reset to checkpoint:', itemId(cp.gun), itemId(cp.bomb));
}

// Fetch a fresh item config by id, following its `location` if the file is only a pointer
export async function fetchItemConfig(kind, id) {
    if (!id) return null;
    try {
        const res = await fetch(`${JSON_PATHS.ROOT}rewards/items/${ITEM_DIRS[kind]}/${id}.json?t=${Date.now()}`);
        if (!res.ok) return null;
        let data = await res.json();
        if (data.location) {
            let loc = data.location;
            if (loc.startsWith('items/')) loc = 'rewards/' + loc;
            loc = loc.replace(/^\/?json\//, '');
            const real = await fetch(`${JSON_PATHS.ROOT}${loc}?t=${Date.now()}`);
            if (real.ok) data = await real.json();
        }
        return data;
    } catch (e) {
        console.error(`Failed to load ${kind} "${id}":`, e);
        return null;
    }
}

// Work out the loadout for a (re)start: saved loadout first, otherwise fresh configs for the starting ids.
// allowStartingItems=false means "carry over only" (level transitions keep exactly what you had).
export async function resolveLoadout({ startGun = null, startBomb = null, allowStartingItems = true } = {}) {
    const saved = loadLoadout();
    const [gun, bomb] = await Promise.all([
        saved.gun || (allowStartingItems ? fetchItemConfig('gun', startGun) : null),
        saved.bomb || (allowStartingItems ? fetchItemConfig('bomb', startBomb) : null),
    ]);
    return { gun, bomb };
}

export function applyLoadout({ gun, bomb }) {
    Globals.gun = isRealGun(gun) ? addGunUpgrades(gun) : { Bullet: { NoBullets: true } };
    Globals.bomb = isRealBomb(bomb) ? bomb : {};
}
