// Maze.js - Maze levels (level JSON "type": "maze"): only the golden path, walked in order, leads anywhere.
// A wrong door takes you back to the start room, so the last room can only be reached by walking the whole
// path without a mistake.
import { Globals } from './Globals.js';
import { showBanner } from './Utils.js';
import { SFX } from './Audio.js';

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

// Say so (changeRoom does the moving)
export function wrongTurn() {
    showBanner('DEJA VU');
    SFX.doorLocked();
}
