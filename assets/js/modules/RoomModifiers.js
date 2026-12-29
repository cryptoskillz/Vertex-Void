// Room modifiers: a twist on a normal room. Room JSON "modifier": one of the names below.
// A level also hands them out when it is generated (see spreadModifiers below):
//   "modifiers": [names] the twists it can use (game.json has the default list: all of them)
//   "modifierChance": the share of its rooms with enemies that get one (0.2 = a fifth of them)
//   "minModifiers": at least this many, where there are rooms to take them (game.json: 1)
// Only reads room data, so the room editor can use this file too. What they do each frame is in
// ModifierEffects.js.
import { Globals } from './Globals.js';
import { enemyEntries } from './RushWaves.js';
import { perkLevel } from './Perks.js';

export const MODIFIERS = {
    backwards: { label: 'Backwards (controls reversed)', banner: 'CONTROLS REVERSED' },
    shrink: { label: 'Shrink (the walls close in)', banner: 'THE WALLS CLOSE IN' },
    squeeze: { label: 'Squeeze (the room squeezes in now and then, then springs back)', banner: 'FEEL THE SQUEEZE' },
    rotate: { label: 'Rotate (the room turns)', banner: 'THE ROOM IS TURNING' },
    spiral: { label: 'Spiral (the room turns and the walls close in)', banner: 'DOWN THE DRAIN', does: ['rotate', 'shrink'] },
    dizzy: { label: 'Dizzy (the room turns, and your controls turn with it)', banner: 'WHICH WAY IS UP?', does: ['rotate'], controlsTurn: true },
    wobble: { label: 'Wobble (the room sways a little)', banner: 'STEADY NOW' },
    wave: { label: 'Wave (the room ripples like a cosine wave)', banner: 'RIDE THE WAVE' },
    large: { label: 'Large (you grow)', banner: 'YOU ARE GROWING' },
    dark: { label: 'Dark (you only see a circle around you; shots light the way)', banner: 'LIGHTS OUT' },
    ice: { label: 'Ice (you keep sliding)', banner: 'ON THIN ICE' },
    wind: { label: 'Wind (everything drifts one way, bullets too)', banner: 'HOLD ON TIGHT' },
    mirror: { label: 'Mirror (a copy of you moves the opposite way, and it can be hit too)', banner: 'MIND YOUR REFLECTION' },
    scroll: { label: 'Scroll (an extra-large room: the view follows you round it)', banner: 'TAKE A LOOK AROUND', big: true },
    // Mixed twists: two at once that work together (like spiral and dizzy above)
    blizzard: { label: 'Blizzard (ice and wind: you slide, and it blows you along)', banner: 'BLIZZARD', does: ['ice', 'wind'] },
    seasick: { label: 'Seasick (the room ripples and sways)', banner: 'FEELING QUEASY?', does: ['wave', 'wobble'] },
    lost: { label: 'Lost (dark, and a wind pushes you about)', banner: 'LOST IN THE DARK', does: ['dark', 'wind'] },
    funhouse: { label: 'Funhouse (controls reversed, and a copy of you the other way)', banner: 'WHICH ONE IS YOU?', does: ['backwards', 'mirror'] },
    copycat: { label: 'Copycat (a mirror copy of you that fires your gun when you do, the other way)', banner: 'MONKEY SEE, MONKEY DO', does: ['mirror'] },
};

const canHaveOwn = r => !r.isBoss && !r.isSecret && (r._type || r.type || 'normal') === 'normal';

// The room's own modifier, or null. Start, boss, shop, upgrade and secret rooms never have one.
function ownModifier(room) {
    if (!room || !MODIFIERS[room.modifier] || room.isBoss || room.isSecret) return null;
    const type = room._type || room.type || 'normal';
    return type === 'normal' || type === 'puzzle' || room.debugTwist ? room.modifier : null; // (the debug menu can twist any room; a puzzle room can bring its own, the mirror)
}

// Is the ghost in this room right now?
const ghostIn = room => room === Globals.roomData && !!Globals.enemies?.some(e => e.type === 'ghost' && !e.isDead);

// The room's modifier, or null. A room the ghost brought a twist to (room.ghostModifier) has it
// while she is in there, and only then.
export function roomModifier(room = Globals.roomData) {
    if (room && MODIFIERS[room.bossTwist]) return room.bossTwist; // the Room Twister's (Bosses.js)
    if (room && MODIFIERS[room.ghostModifier] && !room.isBoss && !room.isSecret && ghostIn(room)) return room.ghostModifier;
    return ownModifier(room);
}

// Ghost rooms: a small chance that when the ghost turns up, she brings a twist with her.
// Level/game JSON "ghost": { "modifierChance": 0.1, "modifiers": [names] } (the defaults are below).
// Squeeze, spiral and large are left out by default: the ghost already closes the walls in.
// Nothing that reverses the controls (backwards, funhouse), ever, even if a level lists it: you can't
// beat the ghost, so they'd stay reversed until you left.
export const GHOST_MODIFIERS = ['rotate', 'wobble', 'wave', 'dizzy'];
export const GHOST_MODIFIER_CHANCE = 0.1;

export function rollGhostModifier(room, ghost = Globals.gameData?.ghost, rnd = Math.random) {
    if (!room || room.ghostModifier || ownModifier(room) || room.isBoss || room.isSecret || room.scroll) return room;
    const type = room._type || room.type;
    if (type === 'trophy') return room; // the trophy room's ghost is a different story
    const names = (ghost?.modifiers || GHOST_MODIFIERS).filter(n => MODIFIERS[n] && !modifierDoes('backwards', n));
    if (!names.length || rnd() >= (ghost?.modifierChance ?? GHOST_MODIFIER_CHANCE)) return room;
    room.ghostModifier = names[Math.floor(rnd() * names.length)];
    return room;
}

// A scroll room: the room grows to twice the standard size each way, and everything in it moves out with
// it (obstacles grow too, so its shape reads the same). It has half as many enemies again to fill it. The view
// follows you round it (Viewport.js).
export const SCROLL_SIZE = { width: 2560, height: 1440 };
export function makeScroll(room) {
    const sx = SCROLL_SIZE.width / (room.width || 800), sy = SCROLL_SIZE.height / (room.height || 600);
    const scale = o => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(scale); return; }
        if (typeof o.x === 'number') o.x = Math.round(o.x * sx);
        if (typeof o.y === 'number') o.y = Math.round(o.y * sy);
        Object.keys(o).forEach(k => { if (o[k] && typeof o[k] === 'object') scale(o[k]); });
    };
    [room.enemies, room.switches, room.chests, room.rush?.waves].forEach(scale);
    (room.obstacles || []).forEach(o => {
        o.x = Math.round(o.x * sx); o.y = Math.round(o.y * sy);
        o.w = Math.round(o.w * sx); o.h = Math.round(o.h * sy);
    });
    const groups = [...(Array.isArray(room.enemies) ? room.enemies : Object.values(room.enemies || {})), ...(Array.isArray(room.rush?.waves) ? room.rush.waves.flat() : [])];
    groups.forEach(g => { if (g && typeof g === 'object') g.count = Math.ceil((typeof g.count === 'number' ? g.count : 1) * 1.5); });
    if (room.doors) Object.values(room.doors).forEach(d => { if (!d) return; delete d.x; delete d.y; });
    room.width = SCROLL_SIZE.width;
    room.height = SCROLL_SIZE.height;
    room.scroll = true;
    return room;
}

// Does the room do this? (Some modifiers are two others at once.)
export const modifierDoes = (what, name = roomModifier()) => name === what || !!MODIFIERS[name]?.does?.includes(what);

// Can a generated room be given a twist? Normal rooms with enemies only.
export function canTakeModifier(room) {
    if (!room || room.isBoss || room.isSecret || room.modifier) return false;
    const type = room._type || room.type || 'normal';
    return type === 'normal' && enemyEntries(room).length > 0;
}

// Which way the wind blows in a room, in degrees (0 = to the right, 90 = down). Set when the level is
// made; a room given "wind" by hand gets one from its name, so it is the same every time.
export function windAngle(room = Globals.roomData) {
    if (Number.isFinite(room?.windAngle)) return room.windAngle;
    let h = 0;
    for (const c of String(room?.name || '')) h = (h * 31 + c.charCodeAt(0)) | 0;
    return (Math.abs(h) % 8) * 45;
}

// Hand out a level's twists once its rooms are made (rooms: in map order). A share of the rooms that can
// take one get one ("modifierChance"), and at least "minModifiers". The types are dealt like cards from a
// shuffled deck, so every type comes up once before any comes up twice, and none is favoured. Rooms that
// have a twist of their own by hand count towards the share. Returns the rooms given one.
export function spreadModifiers(rooms, level = Globals.gameData, rnd = () => Globals.random()) {
    // (a room made a scroll room by hand grows here too)
    rooms.forEach(r => { if (r && MODIFIERS[r.modifier]?.big && !r.scroll && canHaveOwn(r)) makeScroll(r); });
    const names = (level?.modifiers || []).filter(n => MODIFIERS[n]);
    if (!names.length) return [];
    const open = rooms.filter(canTakeModifier);
    const handSet = rooms.filter(r => r && !r.isBoss && !r.isSecret && (r._type || r.type || 'normal') === 'normal' && MODIFIERS[r.modifier]).length;
    const exact = (open.length + handSet) * Math.max(0, Math.min(1, level.modifierChance ?? 0));
    let want = Math.floor(exact) + (rnd() < exact % 1 ? 1 : 0);
    want = Math.max(want, level.minModifiers ?? 0) - handSet;
    want = Math.max(0, Math.min(open.length, want));
    // Which rooms: a shuffle of the open ones
    const pool = [...open];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let deck = [];
    return pool.slice(0, want).map(room => {
        if (!deck.length) {
            deck = [...names];
            for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        }
        room.modifier = deck.pop();
        if (modifierDoes('wind', room.modifier)) room.windAngle = Math.floor(rnd() * 8) * 45;
        if (MODIFIERS[room.modifier]?.big) makeScroll(room);
        return room;
    });
}

const OPPOSITE = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };

// Is the player moving this way? ('KeyW' = up, and so on.) Use this rather than Globals.keys for
// movement, so a backwards room can swap the keys. Aiming (the arrow keys) is never swapped.
// The "Can't Be Confused" upgrade keeps them the right way round.
// Reversed controls: only until the room is beaten (or while the ghost has brought the twist in). A maze room
// that filled up again after a wrong turn (refilled) was beaten already, so it stays the right way round.
export const controlsReversed = () => {
    const room = Globals.roomData, m = roomModifier(room);
    return modifierDoes('backwards', m) && !perkLevel('unconfused') && ((!room?.cleared && !room?.refilled) || (!!m && m === room.ghostModifier));
};
export function moveKey(code) {
    return !!Globals.keys[controlsReversed() ? OPPOSITE[code] : code];
}

// A direction on the screen, as a direction in the room. They only differ while the room is turned
// (Globals.roomTurn, degrees): up stays up on screen, except in a dizzy room, where it turns with the room.
export function onScreen(x, y) {
    if (!Globals.roomTurn || MODIFIERS[roomModifier()]?.controlsTurn) return [x, y];
    const a = -Globals.roomTurn * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a);
    return [x * cos - y * sin, x * sin + y * cos];
}

// Which way the player is moving and aiming, in the room
export const moveVector = () => onScreen(moveKey('KeyD') - moveKey('KeyA'), moveKey('KeyS') - moveKey('KeyW'));
export const aimVector = () => {
    const k = code => !!Globals.keys[code];
    return onScreen(k('ArrowRight') - k('ArrowLeft'), k('ArrowDown') - k('ArrowUp'));
};
// Which way to shoot: 8 ways, so two arrows together (up and right) shoot diagonally. Always one long, so a
// diagonal shot is no faster. Opposite arrows cancel out; if that leaves nothing, up wins, then down, then left.
export const shotVector = () => {
    const k = code => !!Globals.keys[code];
    let x = k('ArrowRight') - k('ArrowLeft'), y = k('ArrowDown') - k('ArrowUp');
    if (!x && !y) [x, y] = k('ArrowUp') ? [0, -1] : k('ArrowDown') ? [0, 1] : k('ArrowLeft') ? [-1, 0] : k('ArrowRight') ? [1, 0] : [0, 0];
    const len = Math.hypot(x, y) || 1;
    return onScreen(x / len, y / len);
};
