// Perks.js - upgrades bought for good in the upgrade room that change how a run plays out,
// rather than a number on the player. Each purchase is one level (stored as { type: 'perk', attr }).
//   startGun     - a free gun waits in the first room of every run. Higher levels allow rarer guns.
//   startBomb    - the same for bombs
//   redShards    - more red shards from every drop (+25% a level)
//   greenShards  - more green shards from every drop (+25% a level)
//   secondChance - come back once (a level) per run instead of dying
//   shopDiscount - shard prices on chests and shop items 10% lower a level
//   lucky        - rarer room rewards: uncommon and up drop 25% more often a level
//   magnet       - shards fly to you from further away
//   unconfused   - "Can't Be Confused": backwards rooms don't reverse your controls
//   torch        - a dark room is lit by a torch: without one you can barely see past your own nose
//   secretSense  - "Secret Sense": a sonar ping (and two knocks on a joypad) as you walk into a room with a
//                  secret (bombable) wall that is still hidden (SecretSense.js)
import { Globals } from './Globals.js';
import { getUpgrades, Save, KEYS } from './Storage.js';
import { emit, EVENTS } from './Events.js';

export const SHARD_BOOST_PER_LEVEL = 0.25;
export const DISCOUNT_PER_LEVEL = 0.1;
export const LUCK_PER_LEVEL = 0.25;
export const MAGNET_RANGE_PER_LEVEL = 80; // px, on top of the normal pickup range

// --- Secret Sense: does this room still hide a secret wall? ---
export const hidesSecret = room => Object.values(room?.doors || {}).some(d => d && d.active && d.hidden);

export const perkLevel = attr => getUpgrades().filter(u => u.type === 'perk' && u.attr === attr).length;

// --- Shards ---
// A shard drop with the shard perks applied. Nothing stays nothing.
export function boostShards(type, amount) {
    if (!amount) return amount;
    const level = perkLevel(type === 'red' ? 'redShards' : 'greenShards');
    return level ? Math.ceil(amount * (1 + SHARD_BOOST_PER_LEVEL * level)) : amount;
}

// --- Shop Discount: shard prices (keys cost the same) ---
export function shardPrice(cost, unlockType = '') {
    const level = perkLevel('shopDiscount');
    if (!level || !/shard|red|green|geen/i.test(unlockType)) return cost;
    return Math.max(1, Math.round(cost * (1 - DISCOUNT_PER_LEVEL * level)));
}

// --- Lucky: a room reward's chance for a rarity ---
export function luckyChance(rarity, chance) {
    const level = perkLevel('lucky');
    if (!level || !chance || (rarity || 'common').toLowerCase() === 'common') return chance;
    return Math.min(1, chance * (1 + LUCK_PER_LEVEL * level));
}

// --- Magnet: how far away a shard starts flying to you (0 = off) ---
export const magnetRange = () => perkLevel('magnet') * MAGNET_RANGE_PER_LEVEL;

// --- Second Chance: revives left this run ---
// Globals.revivesUsed is reset with the run (forgetRun / page load)
export function trySecondChance() {
    const p = Globals.player;
    if (!p || (Globals.revivesUsed || 0) >= perkLevel('secondChance')) return false;
    Globals.revivesUsed = (Globals.revivesUsed || 0) + 1;
    p.hp = Math.max(1, Math.ceil((p.maxHp || 3) / 2));
    p.invulnUntil = Date.now() + 2000;
    return true;
}

// --- Starting Gun / Starting Bomb ---
// Which rarities each can be, by level
const START_RARITIES = {
    gun: [[], ['common', 'uncommon'], ['common', 'uncommon', 'rare'], ['common', 'uncommon', 'rare', 'legendary']],
    bomb: [[], ['common', 'uncommon'], ['common', 'uncommon', 'rare', 'legendary']],
};
const PATHS = { gun: 'guns/player', bomb: 'bombs/' };

// The gun (or bomb) the perk gives for this seed, or null. Picked from the seed without touching
// the game's random numbers, so restarting a seed gives the same one and the level stays the same.
export function startItemFor(kind, level, seed, templates) {
    const tiers = START_RARITIES[kind];
    const rarities = tiers[Math.min(level, tiers.length - 1)];
    const pool = (templates || []).filter(i => i && i.type === kind && !i.special && !i.starter &&
        i.location && i.location.includes(PATHS[kind]) && rarities.includes(i.rarity || 'common'));
    if (!pool.length) return null;
    let h = 2166136261 >>> 0;
    for (const c of `start${kind}:${seed}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return pool[h % pool.length];
}
export const startGunFor = (level, seed, templates) => startItemFor('gun', level, seed, templates);

const hasGun = () => !!Globals.gun?.Bullet && !Globals.gun.Bullet.NoBullets && !Globals.gun.Bullet.bubbles; // (the pacifier's bubbles hurt no one)
const hasBomb = () => !!Globals.bomb && Object.keys(Globals.bomb).length > 0;

// Drop them in the first room of a new run: once per run (a new run, restart or page load sets
// Globals.startGunPending / startBombPending), never in a boss room (Level 0 starts in one), and
// not before the player has a gun / bomb at all (Boss 2 hands out the first ones): then it waits.
// They go either side of the room's middle, clear of the portal (always in the middle).
export function spawnStartItems() {
    const spawned = [];
    if (Globals.roomData?.isBoss) return spawned;
    const w = Globals.roomData?.width || Globals.canvas.width, h = Globals.roomData?.height || Globals.canvas.height;
    const templates = window.allItemTemplates || Globals.CACHE?.itemTemplates;
    [['gun', 'startGun', 'startGunPending', hasGun, -170], ['bomb', 'startBomb', 'startBombPending', hasBomb, 170]]
        .forEach(([kind, perk, pending, has, dx]) => {
            const level = perkLevel(perk);
            if (!level || Globals[pending] === false || !has()) return;
            const data = startItemFor(kind, level, Globals.seed, templates);
            if (!data) return;
            const item = {
                x: w / 2 + dx, y: h / 2, data,
                roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                vx: 0, vy: 0, solid: true, moveable: true, friction: 0.9, size: 15,
                floatOffset: Math.random() * 100, startItem: kind
            };
            Globals.groundItems.push(item);
            Globals[pending] = false;
            spawned.push(item);
        });
    return spawned;
}

// A new run at level 4 (from the main menu, or New Run) with no gun or bomb: the Keeper puts a peashooter and a
// bomb on the floor of the start room, "still scared to use the things you love?". Take them or leave them (a
// pacifist run goes on). Only then: not on Replay Level, not at later levels (Chris, 20 Dec).
// Globals.freshRun is set by newRun and by starting from the welcome screen (not after a portal).
const OFFER = { gun: 'rewards/items/guns/player/peashooter.json', bomb: 'rewards/items/bombs/normal.json' };
export async function offerTools() {
    const fresh = Globals.freshRun;
    Globals.freshRun = false;
    const level = parseInt((Save.str(KEYS.CURRENT_LEVEL) || '').match(/levels\/(\d+)\.json$/)?.[1] ?? '-1', 10);
    if (!fresh || level !== 4 || Globals.roomData?.isBoss) return [];
    const missing = [['gun', hasGun, -90], ['bomb', hasBomb, 90]].filter(([, has]) => !has());
    if (!missing.length) return [];
    const w = Globals.roomData?.width || Globals.canvas.width, h = Globals.roomData?.height || Globals.canvas.height;
    const items = [];
    for (const [kind, , dx] of missing) {
        try {
            const data = await (await fetch('json/' + OFFER[kind])).json();
            if (!data.location) data.location = OFFER[kind];
            data.offered = kind; // (the Keeper notices if it's still lying there when you leave: Narrator.js)
            const item = {
                x: w / 2 + dx, y: h / 2 + 130, data, // (below the middle: clear of the portal and the perk drops)
                roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                vx: 0, vy: 0, solid: true, moveable: true, friction: 0.9, size: 15,
                floatOffset: Math.random() * 100, offered: kind
            };
            Globals.groundItems.push(item);
            items.push(item);
        } catch (e) { console.warn('No offered ' + kind, e); }
    }
    Globals.toolsLeft = items.map(i => i.offered); // until picked up
    if (items.length) emit(EVENTS.TOOLS_OFFERED, { kinds: items.map(i => i.offered) });
    return items;
}
