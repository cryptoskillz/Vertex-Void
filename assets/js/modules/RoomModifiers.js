// Room modifiers: a twist on a normal room. Room JSON "modifier": one of the names below.
// A level can also hand them out: "modifiers": [names] and "modifierChance" (default 0), the chance
// that a normal room with enemies and no modifier of its own gets one when the level is generated.
// Only reads room data, so the room editor can use this file too. What they do each frame is in
// ModifierEffects.js.
import { Globals } from './Globals.js';
import { enemyEntries } from './RushWaves.js';
import { perkLevel } from './Perks.js';

export const MODIFIERS = {
    backwards: { label: 'Backwards (controls reversed)', banner: 'CONTROLS REVERSED' },
    squeeze: { label: 'Squeeze (the walls close in)', banner: 'THE WALLS CLOSE IN' },
    rotate: { label: 'Rotate (the room turns)', banner: 'THE ROOM IS TURNING' },
    spiral: { label: 'Spiral (the room turns and the walls close in)', banner: 'DOWN THE DRAIN', does: ['rotate', 'squeeze'] },
    dizzy: { label: 'Dizzy (the room turns, and your controls turn with it)', banner: 'WHICH WAY IS UP?', does: ['rotate'], controlsTurn: true },
    wobble: { label: 'Wobble (the room sways a little)', banner: 'STEADY NOW' },
    wave: { label: 'Wave (the room ripples like a cosine wave)', banner: 'RIDE THE WAVE' },
    large: { label: 'Large (you grow)', banner: 'YOU ARE GROWING' },
};

// The room's own modifier, or null. Start, boss, shop, upgrade and secret rooms never have one.
function ownModifier(room) {
    if (!room || !MODIFIERS[room.modifier] || room.isBoss || room.isSecret) return null;
    const type = room._type || room.type || 'normal';
    return type === 'normal' ? room.modifier : null;
}

// Is the ghost in this room right now?
const ghostIn = room => room === Globals.roomData && !!Globals.enemies?.some(e => e.type === 'ghost' && !e.isDead);

// The room's modifier, or null. A room the ghost brought a twist to (room.ghostModifier) has it
// while she is in there, and only then.
export function roomModifier(room = Globals.roomData) {
    if (room && MODIFIERS[room.ghostModifier] && !room.isBoss && !room.isSecret && ghostIn(room)) return room.ghostModifier;
    return ownModifier(room);
}

// Ghost rooms: a small chance that when the ghost turns up, she brings a twist with her.
// Level/game JSON "ghost": { "modifierChance": 0.1, "modifiers": [names] } (the defaults are below).
// Squeeze, spiral and large are left out by default: the ghost already closes the walls in.
export const GHOST_MODIFIERS = ['rotate', 'wobble', 'wave', 'backwards', 'dizzy'];
export const GHOST_MODIFIER_CHANCE = 0.1;

export function rollGhostModifier(room, ghost = Globals.gameData?.ghost, rnd = Math.random) {
    if (!room || room.ghostModifier || ownModifier(room) || room.isBoss || room.isSecret) return room;
    const type = room._type || room.type;
    if (type === 'trophy') return room; // the trophy room's ghost is a different story
    const names = (ghost?.modifiers || GHOST_MODIFIERS).filter(n => MODIFIERS[n]);
    if (!names.length || rnd() >= (ghost?.modifierChance ?? GHOST_MODIFIER_CHANCE)) return room;
    room.ghostModifier = names[Math.floor(rnd() * names.length)];
    return room;
}

// Does the room do this? (Some modifiers are two others at once.)
export const modifierDoes = (what, name = roomModifier()) => name === what || !!MODIFIERS[name]?.does?.includes(what);

// Give a generated room a random modifier from the level's list
export function applyModifier(room, level = Globals.gameData, rnd = () => Globals.random()) {
    if (!room || room.modifier) return room;
    const names = (level?.modifiers || []).filter(n => MODIFIERS[n]);
    if (!names.length || !enemyEntries(room).length || rnd() >= (level.modifierChance ?? 0)) return room;
    room.modifier = names[Math.floor(rnd() * names.length)];
    return room;
}

const OPPOSITE = { KeyW: 'KeyS', KeyS: 'KeyW', KeyA: 'KeyD', KeyD: 'KeyA' };

// Is the player moving this way? ('KeyW' = up, and so on.) Use this rather than Globals.keys for
// movement, so a backwards room can swap the keys. Aiming (the arrow keys) is never swapped.
// The "Can't Be Confused" upgrade keeps them the right way round.
export const controlsReversed = () => roomModifier() === 'backwards' && !perkLevel('unconfused');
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
// One arrow at a time, for shooting: up and down win over left and right
export const shotVector = () => {
    const k = code => !!Globals.keys[code];
    return onScreen(...(k('ArrowUp') ? [0, -1] : k('ArrowDown') ? [0, 1] : k('ArrowLeft') ? [-1, 0] : k('ArrowRight') ? [1, 0] : [0, 0]));
};
