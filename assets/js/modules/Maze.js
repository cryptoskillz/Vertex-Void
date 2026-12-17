// Maze.js - Maze levels (level JSON "type": "maze"): only the golden path, walked in order, leads anywhere.
// A wrong door brings you out on the other side of the room you were already in, and from then on so does
// every way forward, the right one included, until you go back to the start. So the last room can only be
// reached by walking the whole path without a mistake.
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
    if (Globals.goldenPathFailed) return true;
    return !(step === reached + 1 && from === path[reached]);
}

// The wrong turn itself
export function wrongTurn() {
    Globals.goldenPathFailed = true;
    Globals.bullets = [];
    showBanner('DEJA VU');
    SFX.doorLocked();
}
