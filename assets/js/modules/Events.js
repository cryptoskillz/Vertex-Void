// Events.js - a tiny publish/subscribe bus for game moments.
// Game code calls emit(EVENTS.X, data) at the moment it happens; systems that want to
// react (the narrator, achievements, the ghost) call on(EVENTS.X, handler).
// A failing listener is logged and never breaks the game loop.

export const EVENTS = {
    NEW_RUN: 'newRun',                // {}                      a fresh run (N, or back to the menu), not a restart
    RUN_STARTED: 'runStarted',        // { level }               startGame finished, play begins
    ROOM_ENTERED: 'roomEntered',      // { x, y, room, firstVisit }
    ROOM_CLEARED: 'roomCleared',      // { x, y, room }
    ENEMY_KILLED: 'enemyKilled',      // { enemy }
    BOSS_KILLED: 'bossKilled',        // { enemy }
    PLAYER_HURT: 'playerHurt',        // { amount, hp }
    PLAYER_DIED: 'playerDied',        // {}
    GHOST_APPEARED: 'ghostAppeared',  // { x, y }
    GHOST_NEAR: 'ghostNear',          // {}                      she appears in a few seconds
    ITEM_PICKED_UP: 'itemPickedUp',   // { item }  item config (type, name, location...)
    KEY_NEEDED: 'keyNeeded',          // {}                      pushing at a key door without a key (every frame)
    MAP_GIVEN: 'mapGiven',            // {}                      lost in a maze often enough to get the minimap
    BONUS: 'bonus',                   // { kind }                a special reward: 'speedy', 'perfect', 'noDamage', 'shooter', 'key', 'ghost'
    STUCK: 'stuck',                   // { kind }                no way on without a 'key' or a 'bomb' (the Keeper laughs, then gives)
    GIFT: 'gift',                     // { kind, last }          the Keeper left a 'key' or a 'bomb' (last: his last one this level)
    PUZZLE: 'puzzle',                 // { kind, room }          a puzzle room: 'solved', 'skipped' (beat the timer), 'tooSlow', 'wrong', 'stuck'
    ESCAPE: 'escape',
    PACIFIER_GIVEN: 'pacifierGiven',  // {}                      a pacifist run's last boss escaped: the pacifier is on the floor (Rooms.js)
    CONFETTI: 'confetti',             // {}                      the confetti bomb went off (Bombs.js)
    PACIFIER_FIRED: 'pacifierFired',  // {}                      the trigger pulled on the pacifier (Weapons.js)
    TOOLS_OFFERED: 'toolsOffered',    // { kinds }               a new run at level 4 with no gun/bomb: the Keeper puts them down (Perks.js)
    DEJA_VU: 'dejaVu',                // { to }                  a wrong turn in the maze sends you back (Maze.js)                 // { kind, room, pocket }  the lock switch's way out (Escape.js): 'offer' (shut in: bring it), 'beyond' (it came to you), 'start', 'done', 'boss', 'out'
    LEVEL_COMPLETE: 'levelComplete',  // { level }
    GAME_OVER: 'gameOver',            // {}
    GAME_WON: 'gameWon',              // {}
};

const listeners = new Map();

export function on(event, handler) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event).add(handler);
    return () => off(event, handler);
}

export function once(event, handler) {
    const unsub = on(event, (data) => {
        unsub();
        handler(data);
    });
    return unsub;
}

export function off(event, handler) {
    listeners.get(event)?.delete(handler);
}

export function emit(event, data = {}) {
    const set = listeners.get(event);
    if (!set) return;
    for (const handler of [...set]) {
        try {
            handler(data);
        } catch (e) {
            console.error(`Event listener for "${event}" failed`, e);
        }
    }
}

// Test/debug helper
export function clearListeners() {
    listeners.clear();
}
