// What room modifiers do while you play (the list of them is in RoomModifiers.js)
import { Globals } from './Globals.js';
import { showBanner } from './Utils.js';
import { MODIFIERS, roomModifier } from './RoomModifiers.js';

let room = null;      // the room the state below belongs to
let banner = null;    // waiting to be shown

// Each frame, after everything has moved
export function updateModifier() {
    const modifier = roomModifier();
    if (room !== Globals.roomData) {
        room = Globals.roomData;
        banner = modifier ? MODIFIERS[modifier].banner : null;
    }
    // Wait for any other banner (a key bonus) to finish
    if (banner && Globals.elements.perfect?.style.display !== 'block') {
        showBanner(banner);
        banner = null;
    }
}
