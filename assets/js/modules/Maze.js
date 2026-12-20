// Maze.js - Maze levels (level JSON "type": "maze"): only the golden path, walked in order, leads anywhere.
// A wrong door takes you back to the start room, so the last room can only be reached by walking the whole
// path without a mistake.
import { Globals } from './Globals.js';
import { showBanner } from './Utils.js';
import { SFX } from './Audio.js';
import { emit, EVENTS } from './Events.js';
import { turnOnMusic } from './Unlocks.js';
import { spawnRoomRewards } from './Pickups.js';

const MAP_AFTER = 5; // wrong doors before the Keeper gives you the minimap

export const isMaze = () => Globals.gameData?.type === 'maze';

const isPlainRoom = room => !!room && !room.isSecret && (!room._type || room._type === 'normal');

// Would leaving `from` for `to` ("x,y" coords) be a wrong turn?
// Shops, upgrade rooms and secret rooms are never wrong, and you can always walk back.
export function isWrongTurn(from, to) {
    if (!isMaze()) return false;
    const path = Globals.goldenPath, reached = Globals.goldenPathIndex;
    const step = path.indexOf(to);
    if (step === -1) return isPlainRoom(Globals.levelMap[to]?.roomData);
    if (step <= reached) return false; // back the way you came
    return !(step === reached + 1 && from === path[reached]);
}

// Say so, and mark the room behind that door so the minimap shows it in red (changeRoom does the moving)
export function wrongTurn(to) {
    if (Globals.levelMap[to]) Globals.levelMap[to].wrongWay = true;
    showBanner('DEJA VU');
    emit(EVENTS.DEJA_VU, { to });
    SFX.doorLocked();
    if (++Globals.wrongTurns === MAP_AFTER) emit(EVENTS.MAP_GIVEN);
}

// A maze has no minimap until you have been lost often enough. null: not a maze, so the usual rules apply.
export const mazeMap = () => isMaze() ? Globals.wrongTurns >= MAP_AFTER : null;

// The maze's track is its hint, so the Keeper turns the music on if it is locked or muted. Music that was
// only muted is turned on once: mute it again and it stays off.
let musicGiven = false;
export function giveMusic() {
    const locked = !Globals.gameData.music;
    if (!isMaze() || !(locked || (Globals.musicMuted && !musicGiven))) return false;
    musicGiven = true;
    // A loan for the maze only: the next level (or a new run, or the menu) has the music your unlocks allow (Game.js)
    if (!Globals.musicLoan) Globals.musicLoan = { muted: Globals.musicMuted };
    turnOnMusic(Globals.levelMusic, { forGood: false });
    return true;
}

// After a wrong turn the rooms you have beaten fill up again. Their doors stay open (see isRoomLocked).
// Beating one again rolls its rewards again, fresh: so a bad roll the first time round (no health, say)
// isn't the same every time you walk the path. Once beaten it is a plain beaten room again (no longer refilled).
export function refillRooms() {
    Object.entries(Globals.visitedRooms).forEach(([coord, entry]) => {
        const room = entry.roomData;
        if (coord === '0,0' || room.isBoss || !isPlainRoom(room) || !room.cleared) return;
        room.refilled = true;
        room.cleared = false;
        entry.cleared = false;
        entry.savedEnemies = null;
        entry.savedItems = null; // what you left lying there last time round is gone (beating it again drops fresh)
    });
}

// A maze is walked again and again, so you get strong but never get healed. Beating a room in a maze has a
// chance of dropping a heart (Hp +1), better the more often you have been sent back.
// Level JSON "mazeHealth": { "chance": 0.25, "perWrongTurn": 0.1, "max": 0.7 }
export function mazeHealthChance() {
    const cfg = { chance: 0.25, perWrongTurn: 0.1, max: 0.7, ...(Globals.gameData?.mazeHealth || {}) };
    return Math.min(cfg.max, cfg.chance + cfg.perWrongTurn * (Globals.wrongTurns || 0));
}

export function mazeHealthDrop(roll = Math.random(), room = Globals.roomData) {
    const fight = (Array.isArray(room?.enemies) ? room.enemies : Object.values(room?.enemies || {})).some(e => (e?.count ?? 1) > 0) || !!room?.rush;
    if (!isMaze() || !fight || roll >= mazeHealthChance()) return false; // (only for a room you fought through)
    const heart = (window.allItemTemplates || []).find(i => /modifiers\/player\/addhp/.test(i?.location || ''));
    return !!heart && spawnRoomRewards(heart);
}
