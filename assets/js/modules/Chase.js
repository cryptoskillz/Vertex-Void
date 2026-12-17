// Chase.js - Ghost chase levels (level JSON "type": "ghostChase").
// The ghost comes through the door after you in every room, whoever else is in there. The doors never
// lock, she gets faster the further you go, and the level ends in a room with no boss, just the way out.
// Level JSON "ghost": { "roomGhostTimer": ms before she follows you in, "chaseSpeed": { start, perRoom, max } }
import { Globals } from './Globals.js';

export const isChase = () => Globals.gameData?.type === 'ghostChase';

// Her speed, by how many rooms you have been in (the player's is 4)
export function chaseSpeed() {
    const { start = 1.5, perRoom = 0.1, max = 2.6 } = Globals.gameData?.ghost?.chaseSpeed || {};
    return Math.min(max, start + perRoom * Math.max(0, Object.keys(Globals.visitedRooms || {}).length - 2));
}
