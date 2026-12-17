// Rush rooms: a room fought in waves. Room JSON:
//   "rush": { "delay": 1500, "waves": 3 }            - the room's own enemies 3 times, with one more
//                                                      enemy each wave (never more than double)
//   "rush": { "delay": 1500, "waves": [[...], ...] }  - exactly these waves; each is a list in the same
//                                                      format as "enemies" (gauntlets and bosses too)
// A wave is over when everything in it is dead, including anything a gauntlet made.
// Only reads room data, so the room editor can use this file too. The spawning is in Enemies.js.
const copy = v => JSON.parse(JSON.stringify(v));
const countOf = g => g.count ?? 1;

// Every wave's enemy list, or [] if the room isn't a rush room
export function rushWaves(room) {
    const waves = room?.rush?.waves;
    if (Array.isArray(waves)) return waves.filter(w => Array.isArray(w) && w.length);
    const n = Math.floor(Number(waves) || 0), base = room?.enemies || [];
    if (n < 2 || !base.length) return [];
    const total = base.reduce((sum, g) => sum + countOf(g), 0);
    return Array.from({ length: n }, (_, wave) => {
        const list = copy(base);
        for (let i = 0; i < Math.min(wave, total); i++) {
            const g = list[i % list.length];
            g.count = countOf(g) + 1;
        }
        return list;
    });
}

// Every enemy entry the room can spawn, over all its waves
export function enemyEntries(room) {
    const waves = rushWaves(room);
    return waves.length ? waves.flat() : (room?.enemies || []);
}

// Are there waves still to come? (room._rush is set when the room's enemies spawn)
export function rushPending(room) {
    return !!room?._rush && !room.cleared && room._rush.wave < rushWaves(room).length;
}

// A rush is worth more than its enemies one wave at a time: +1 hardness per extra wave, up to 10
export function effectiveHardness(room) {
    const hardness = Number(room?.hardness) || 0;
    return Math.max(hardness, Math.min(10, hardness + Math.max(0, rushWaves(room).length - 1)));
}
