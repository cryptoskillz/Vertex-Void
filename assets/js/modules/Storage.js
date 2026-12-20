// Storage.js - the only module that talks to localStorage.
// No imports on purpose, so Globals.js can use it while it is being set up.
// Key names are unchanged from older versions, so existing saves keep working.
// Persistence.js re-exports everything here; game code should import from Persistence.js.

export const KEYS = {
    // Run in progress
    PLAYER_STATE: 'rogue_player_state',
    TRANSITION: 'rogue_transition',
    CURRENT_LEVEL: 'rogue_current_level',
    CURRENT_LEVEL_NAME: 'current_level_name',
    LEVEL_SPLITS: 'rogue_level_splits',
    LOADOUT: 'vv_loadout',
    LOADOUT_CHECKPOINT: 'vv_loadout_checkpoint',
    LOADOUT_CARRIED: 'vv_loadout_carried',
    RUN_KILLED: 'vv_run_killed', // this run has killed something with a gun or bomb (no pacifist gun at the end) // set at a portal: the next level gets exactly the loadout saved, even an empty one

    // Progress kept between runs
    STATS: 'rogue_stats',
    NUMBER_OF_RUNS: 'numberOfRuns',
    BEST_RUN_TIME: 'bestRunTime',
    SPEEDY_RECORDS: 'vv_speedy_records', // fastest clear of each room, in ms
    UNLOCKED_IDS: 'game_unlocked_ids',
    UNLOCKS: 'game_unlocks',
    UPGRADES: 'game_upgrades',
    CURRENCY_RED: 'currency_red',
    CURRENCY_GREEN: 'currency_green',
    PIGGY_BANK: 'piggy_bank_balance',
    UPGRADE_PERMANENT_PREFIX: 'upgrade_permanent_',
    UPGRADE_SPENT_PREFIX: 'upgrade_amountSpent_',

    // Settings / tools
    MUSIC_MUTED: 'music_muted',
    PERMANENCE: 'permanence_mode',
    NARRATOR_SAID: 'narrator_said',
    SETTING_MUSIC: 'setting_music',
    SETTING_SFX: 'setting_sfx',
    GAME_DATA: 'game_data',
    DEBUG_ROOM: 'debugRoomData',
    HUD_SEEN: 'vv_hud_seen', // HUD pieces you have had at least once

    // Old per-stat keys (only read; rogue_stats is the real store)
    LEGACY_STATS: {
        playerDeathCount: 'playerDeathCount',
        killEnemyCount: 'killEnemyCount',
        killBossCount: 'killBossCount',
        perfectRoomCount: 'perfectRoomCount',
        speedyBonusCount: 'speedyBonusCount',
        gameBeatCount: 'gameBeatCount',
        ghostTimeSurvived: 'ghostTimeSurvived',
    },
};

// Wiped when a run ends and you go back to the menu. The loadout is kept on purpose,
// so the main menu and debug teleports don't take your weapons.
export const SESSION_KEYS = [KEYS.PLAYER_STATE, KEYS.TRANSITION, KEYS.CURRENT_LEVEL];

// Wiped by "New Game". The current_*/base_* keys are the pre-Persistence loadout keys.
export const HARD_RESET_KEYS = [
    KEYS.LOADOUT, KEYS.LOADOUT_CHECKPOINT, KEYS.LOADOUT_CARRIED, KEYS.RUN_KILLED,
    KEYS.PLAYER_STATE, KEYS.TRANSITION, KEYS.CURRENT_LEVEL,
    KEYS.PERMANENCE, KEYS.NARRATOR_SAID,
    KEYS.STATS, KEYS.SPEEDY_RECORDS, KEYS.UNLOCKED_IDS, KEYS.UNLOCKS, KEYS.CURRENCY_RED, KEYS.HUD_SEEN,
    'current_gun', 'current_bomb', 'current_gun_config', 'current_bomb_config',
    'base_gun', 'base_bomb', 'base_gun_config', 'base_bomb_config',
];

export const Save = {
    has: (key) => localStorage.getItem(key) !== null,
    str: (key, fallback = null) => {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : raw;
    },
    // Same as the old parseInt(localStorage.getItem(key) || '0')
    int: (key, fallback = 0) => parseInt(localStorage.getItem(key) || String(fallback)),
    float: (key, fallback = 0) => parseFloat(localStorage.getItem(key) || String(fallback)),
    json: (key, fallback = null) => {
        const raw = localStorage.getItem(key);
        if (!raw) return fallback;
        try {
            return JSON.parse(raw);
        } catch (e) {
            console.warn(`Bad JSON in save key ${key}`, e);
            return fallback;
        }
    },
    // Objects/arrays are stored as JSON; anything else the way localStorage always stored it
    set: (key, value) => {
        localStorage.setItem(key, value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value));
    },
    remove: (key) => localStorage.removeItem(key),
    keysWithPrefix: (prefix) => Object.keys(localStorage).filter(k => k.startsWith(prefix)),
};

// --- Unlocks ---
// The pacifier bomb was the confetti bomb for an afternoon: saves from then get the new name
(function renameOldUnlocks() {
    try {
        const old = 'bombs/confetti', now = 'bombs/pacifier';
        const ids = Save.json(KEYS.UNLOCKED_IDS, []);
        if (Array.isArray(ids) && ids.some(i => String(i).includes(old))) Save.set(KEYS.UNLOCKED_IDS, ids.map(i => String(i).replace(old, now)));
        const raw = Save.str(KEYS.UNLOCKS);
        if (raw && raw.includes(old)) Save.set(KEYS.UNLOCKS, JSON.parse(raw.split(old).join(now)));
    } catch { /* nothing to rename */ }
})();
export const getUnlockedIds = () => Save.json(KEYS.UNLOCKED_IDS, []);
export const saveUnlockedIds = (ids) => Save.set(KEYS.UNLOCKED_IDS, ids);
export const isUnlockedId = (id) => getUnlockedIds().includes(id);
// Adds the id if it is new. Returns true if it was added.
export function addUnlockedId(id) {
    const ids = getUnlockedIds();
    if (ids.includes(id)) return false;
    ids.push(id);
    saveUnlockedIds(ids);
    return true;
}
export const getUnlocks = () => Save.json(KEYS.UNLOCKS, {});
export const saveUnlocks = (unlocks) => Save.set(KEYS.UNLOCKS, unlocks);

// --- Permanent upgrades ---
// An upgrade bought in the upgrade room is saved at once ("pending") but only works once you pick it up off
// the floor. Leave the room or start again without picking it up and it is yours anyway (claimUpgrades), so
// shards spent are never lost. getUpgrades(true) includes the pending ones (for "is it maxed?").
export const getUpgrades = (withPending = false) => Save.json(KEYS.UPGRADES, []).filter(u => withPending || !u.pending);
export const saveUpgrades = (upgrades) => Save.set(KEYS.UPGRADES, upgrades);
export function claimUpgrades(id = null) {
    const all = Save.json(KEYS.UPGRADES, []);
    const claimed = all.filter(u => u.pending && (id === null || u.id === id));
    claimed.forEach(u => delete u.pending);
    if (claimed.length) saveUpgrades(all);
    return claimed;
}

// --- Wipes ---
export function wipeSession() {
    SESSION_KEYS.forEach(Save.remove);
}

export function hardReset() {
    HARD_RESET_KEYS.forEach(Save.remove);
    Save.remove(KEYS.UPGRADES);
    [...Save.keysWithPrefix(KEYS.UPGRADE_PERMANENT_PREFIX), ...Save.keysWithPrefix(KEYS.UPGRADE_SPENT_PREFIX)]
        .forEach(Save.remove);
}

export function wipeEverything() {
    localStorage.clear();
}
