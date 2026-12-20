// Gift.js - The Keeper helps when you are stuck: a key when only a key door leads on, a bomb when only a
// hidden door does. He laughs at you first, and leaves it a few seconds later, if you're still stuck.
// He looks every few seconds as well as on coming into a room, so using your last bomb on the wrong wall
// gets noticed too. So does a fight you can't finish: an enemy walled in by crates, and no bomb (then he only
// laughs, and the lock switch comes to you: Escape.js).
// Trying key doors again and again without a key also earns one key, once per level.
import { Globals } from './Globals.js';
import { emit, on, EVENTS } from './Events.js';
import { JSON_PATHS, STATES } from './Constants.js';
import { canReach, reachMap, isBlocked } from './Obstacles.js';

const SIDES = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
const TRIES = 3;          // separate goes at a key door
const TRY_GAP_MS = 2000;  // standing against the door is one go

let tries = 0;
let lastTry = 0;
let helped = false;       // the gift for trying has been given this level

// Every room you can walk to from here. `through` says which closed doors count as open.
function walk(through = () => false) {
    const map = Globals.levelMap, from = `${Globals.player.roomX},${Globals.player.roomY}`;
    const seen = new Set([from]), queue = [from];
    while (queue.length) {
        const [x, y] = queue.pop().split(',').map(Number);
        for (const [side, [dx, dy]] of Object.entries(SIDES)) {
            const next = `${x + dx},${y + dy}`, door = map[`${x},${y}`]?.roomData.doors?.[side];
            if (!door?.active || !map[next] || seen.has(next)) continue;
            if ((door.hidden || Number(door.locked) > 0) && !through(door)) continue;
            seen.add(next);
            queue.push(next);
        }
    }
    return seen;
}

// What it takes to get to the last room: null (nothing, you can walk there), 'key' or 'bomb'
export function stuckWithout() {
    const boss = Globals.bossCoord, { inventory = {} } = Globals.player;
    if (!boss || !Globals.levelMap?.[boss] || Globals.visitedRooms[boss]) return null;
    const rooms = walk();
    if (rooms.has(boss)) return null;
    const keyDoor = d => !d.hidden && Number(d.locked) === 1;
    const need = walk(keyDoor).has(boss) ? 'key'
        : walk(d => keyDoor(d) || (d.hidden && !d.unbombable)).has(boss) ? 'bomb' : null;
    if (!need || inventory[`${need}s`] > 0) return null;

    // One is already lying about somewhere you can get to
    const here = `${Globals.player.roomX},${Globals.player.roomY}`;
    const lying = [...rooms].some(c => ((c === here ? Globals.groundItems : Globals.levelMap[c].savedItems) || [])
        .some(i => i.data?.modifiers?.[`inventory.${need}s`] || (need === 'bomb' && i.data?.type === 'bomb')));
    return lying ? null : need;
}

async function give(kind) {
    // Without a bomb type a bomb can't be dropped, so then it is a whole bomb item (it comes with three)
    const hasBomb = Globals.bomb && Object.keys(Globals.bomb).length > 0;
    const path = kind === 'key' ? 'inventory/addkey' : hasBomb ? 'inventory/addbomb' : 'bombs/normal';
    const { roomX, roomY } = Globals.player, level = Globals.levelMap;
    const data = await (await fetch(`${JSON_PATHS.ROOT}rewards/items/${path}.json`)).json();
    if (Globals.levelMap !== level || Globals.player.roomX !== roomX || Globals.player.roomY !== roomY) return false;
    if (!data.location) data.location = `rewards/items/${path}.json`;
    // Next to you, towards the middle of the room, on open floor you can get to (never in or behind crates)
    const { x, y } = Globals.player, cx = Globals.canvas.width / 2, cy = Globals.canvas.height / 2;
    const far = Math.hypot(cx - x, cy - y), start = far > 1 ? Math.atan2(cy - y, cx - x) : 0, map = reachMap();
    let spot = { x, y };
    search: for (const d of [80, 60, 110, 45, 140]) for (let k = 0; k < 16; k++) {
        const a = start + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8, sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d;
        if (!isBlocked(sx, sy, 18) && canReach(sx, sy, 15, map)) { spot = { x: sx, y: sy }; break search; }
    }
    Globals.groundItems.push({
        x: spot.x, y: spot.y, roomX, roomY, vx: 0, vy: 0,
        friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: 0, data,
    });
    gifts++;
    emit(EVENTS.GIFT, { kind, n: gifts - 1, last: gifts >= LAST_GIFT });
    return true;
}

const MOCK_FIRST_MS = 4000; // the laugh, then the gift
const LOOK_EVERY_MS = 3000;
const LAST_GIFT = 4;        // the 4th gift in a level is his last: "last chance, then I leave you to your fate"
let gifts = 0;              // gifts left for you this level
let pending = null;         // the gift he has laughed about and will leave: { kind }

// Stuck (kind) or not (null): laugh, then leave it if you still need it
function consider(kind, recheck = stuckWithout) {
    if (!kind || pending || gifts >= LAST_GIFT) return; // he has given up on you
    pending = { kind };
    emit(EVENTS.STUCK, { kind, n: gifts });
    setTimeout(async () => {
        const still = pending?.kind === kind && Globals.gameState === STATES.PLAY && recheck() === kind;
        // A fight you can't reach: he laughs, but he won't hand you a bomb (Chris, 20 Dec: helping you is out
        // of character). The lock switch comes to you instead, and its escape gets you out (Escape.js).
        if (still && recheck === walledIn) emit(EVENTS.ESCAPE, { kind: 'offer', room: Globals.roomData, pocket: false });
        else if (still) await offer(kind);
        pending = null;
    }, MOCK_FIRST_MS);
}

let busy = false;
async function offer(kind) {
    if (!kind || busy) return false;
    busy = true;
    try {
        return await give(kind);
    } catch (e) {
        console.error('No gift', e);
        return false;
    } finally {
        busy = false;
    }
}

// Only once the fighting is over (and after the room has finished setting itself up)
const beaten = () => Globals.roomData?.cleared || Globals.levelMap?.[`${Globals.player.roomX},${Globals.player.roomY}`]?.cleared;
// Shut in with something you can't get at (walled in by crates) and no bomb: 'bomb', or null
export function walledIn() {
    if (beaten() || Globals.player?.inventory?.bombs > 0) return null;
    if (Globals.roomData?._switchBrought || Globals.roomData?._escape) return null; // the switch is already yours
    const live = (Globals.enemies || []).filter(e => !e.isDead && !e.indestructible && e.type !== 'ghost' && !e.isStatDisplay && !e.partOf);
    if (!live.length) return null;
    const map = reachMap();
    if (!live.some(e => !canReach(e.x, e.y, e.size || 15, map))) return null;
    // A bomb on the floor you can walk to (one an enemy dropped, say): pick that up instead
    const lying = (Globals.groundItems || []).some(i => (i.data?.modifiers?.['inventory.bombs'] || i.data?.type === 'bomb') && canReach(i.x, i.y, i.size || 15, map));
    return lying ? null : 'bomb';
}
const look = () => {
    if (Globals.gameState !== STATES.PLAY) return;
    if (beaten()) consider(stuckWithout());
    else consider(walledIn(), walledIn);
};
const check = () => setTimeout(look, 600);

export function setupGifts() {
    on(EVENTS.RUN_STARTED, () => { tries = 0; helped = false; pending = null; gifts = 0; check(); });
    setInterval(look, LOOK_EVERY_MS);
    on(EVENTS.ROOM_ENTERED, check);
    on(EVENTS.ROOM_CLEARED, check);
    on(EVENTS.KEY_NEEDED, async () => {
        const now = Date.now(), again = now - lastTry > TRY_GAP_MS;
        lastTry = now;
        if (!again || helped || ++tries < TRIES) return;
        helped = await offer('key');
    });
}
