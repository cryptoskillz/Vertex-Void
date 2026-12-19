// SecretSense.js - the "Secret Sense" upgrade (upgrade room). A moment after you walk into a room that still
// hides a secret wall you can bomb, you hear a sonar ping, and a joypad knocks twice. So it works with or
// without a pad. Once the wall is bombed open the room says nothing.
import { Globals } from './Globals.js';
import { STATES } from './Constants.js';
import { on, EVENTS } from './Events.js';
import { perkLevel, hidesSecret } from './Perks.js';
import { SFX } from './Audio.js';
import { rumble } from './Gamepad.js';

const AFTER = 400; // ms: once the room has settled (the wall you came in through is no secret any more)
let timer = null;

export function setupSecretSense() {
    on(EVENTS.ROOM_ENTERED, () => {
        clearTimeout(timer);
        if (!perkLevel('secretSense')) return;
        timer = setTimeout(() => {
            if (Globals.gameState !== STATES.PLAY || !hidesSecret(Globals.roomData)) return;
            SFX.sonar();
            rumble(0.5, 0.1, 110);
            timer = setTimeout(() => rumble(0.5, 0.1, 110), 220);
        }, AFTER);
    });
}
