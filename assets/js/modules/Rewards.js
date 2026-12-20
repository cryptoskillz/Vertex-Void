// Room rewards, scaled by how hard the room is.
// game.json "rewards" holds:
//   roomClear.tiers  - drop tables by room hardness ({ maxHardness, ...drop table }); used when a room
//                      has no "item" table of its own (a room's "item" still wins, e.g. the treasure room;
//                      an all-zero "item" counts as none). Hardness 0 rooms get nothing.
//   hardnessScale    - how the bonus tables (speedy, perfect, noDamage, shooter) scale with hardness:
//                      chances above common are multiplied by 1 + (hardness - pivot) * perPoint, clamped to [min, max]
//   bonuses          - per-room bonuses { speedy|perfect|noDamage|shooter: { mult, maxDrop } } built from roomClear.tiers
//   key              - key bonus table; a room's "keyBonus" multiplies its chances
//   speedGoal        - when a room sets no speedGoal (or 0): base + perHp * the room's total enemy hp (ms).
//                      A gauntlet counts its full set of minions; a rush room adds up all its waves and delays
import { Globals } from './Globals.js';
import { Save, KEYS, getUnlockedIds } from './Storage.js';
import { rushWaves } from './RushWaves.js';
import { roomModifier } from './RoomModifiers.js';

const RARITIES = ['common', 'uncommon', 'rare', 'legendary'];

const rewardsConfig = () => Globals.gameData?.rewards || {};
// A room counts as harder than its JSON says if it has a twist: +1 for each extra rush wave and
// +1 for a modifier, up to 10
export function roomHardness(room = Globals.roomData) {
    const hardness = Number(room?.hardness) || 0;
    const extra = Math.max(0, rushWaves(room).length - 1) + (roomModifier(room) ? 1 : 0);
    return Math.max(hardness, Math.min(10, hardness + extra));
}

// The drop table for clearing a room
export function roomClearDrops(room = Globals.roomData) {
    if (!room) return null;
    // A room's own table wins, unless it's all zeros (the editor's default): then use the tiers
    const own = room.item && ['common', 'uncommon', 'rare', 'legendary'].some(r => (room.item[r]?.dropChance || 0) > 0 && (room.item[r]?.count ?? 1) > 0);
    const special = room.item?.special; // (one item, or a list of items that always drop: Pip's gun and bomb)
    if (own || special?.item || (Array.isArray(special) && special.length)) return room.item;
    const tiers = rewardsConfig().roomClear?.tiers;
    if (!Array.isArray(tiers) || !tiers.length) return null;
    const h = roomHardness(room);
    if (h <= 0) return null; // start rooms, empty intro rooms
    const sorted = [...tiers].sort((a, b) => a.maxHardness - b.maxHardness);
    const tier = sorted.find(t => h <= t.maxHardness) || sorted[sorted.length - 1];
    const { maxHardness, ...drops } = tier;
    return drops;
}

export function hardnessMultiplier(hardness) {
    const s = rewardsConfig().hardnessScale;
    if (!s) return 1;
    const m = 1 + (hardness - (s.pivot ?? 5)) * (s.perPoint ?? 0.1);
    return Math.max(s.min ?? 0.5, Math.min(s.max ?? 2, m));
}

// A copy of a bonus table with its uncommon/rare/legendary chances scaled for the room's hardness
export function scaledBonus(table, room = Globals.roomData) {
    if (!table) return table;
    const mult = hardnessMultiplier(roomHardness(room));
    const out = JSON.parse(JSON.stringify(table));
    RARITIES.slice(1).forEach(r => {
        if (out[r] && typeof out[r].dropChance === 'number') {
            out[r].dropChance = Math.min(1, out[r].dropChance * mult);
        }
    });
    return out;
}

// Bonus drops (speedy per room; perfect, noDamage, shooter per streak, sized by the streak's average
// hardness): the room-clear table for that hardness,
// with every chance multiplied by rewards.bonuses[kind].mult (capped at 1) and at most maxDrop items.
// Falls back to the old fixed table (rewards[kind]) scaled for hardness if no bonuses config exists.
export function bonusDrops(kind, room = Globals.roomData) {
    const cfg = rewardsConfig().bonuses?.[kind];
    if (!cfg) return scaledBonus(rewardsConfig()[kind], room);
    const base = roomClearDrops({ hardness: roomHardness(room) });
    if (!base) return null;
    const out = { maxDrop: cfg.maxDrop ?? 1 };
    RARITIES.forEach(r => {
        if (!base[r]) return;
        out[r] = { count: base[r].count ?? 1, dropChance: Math.min(1, (base[r].dropChance || 0) * (cfg.mult ?? 1)) };
    });
    return out;
}

// Average hardness of the rooms in the current streak: the last `count` rooms recorded
// (every streak reset starts the count again, so older entries drop out on their own)
export function streakHardness(list, count) {
    const rooms = (list || []).slice(-Math.max(1, count || 1));
    if (!rooms.length) return 0;
    return rooms.reduce((a, b) => a + b, 0) / rooms.length;
}

// Key bonus (entering a room through a locked door): the bonus table scaled for hardness, then
// by the room's own "keyBonus" multiplier (default 1) on every chance
export function keyBonusDrops(table, room = Globals.roomData) {
    const out = scaledBonus(table, room);
    const k = room?.keyBonus ?? 1;
    RARITIES.forEach(r => {
        if (out?.[r] && typeof out[r].dropChance === 'number') out[r].dropChance = Math.min(1, out[r].dropChance * k);
    });
    return out;
}

// The speedy timer is a HUD piece you unlock: until you have it (or game.json's showSpeedyTimer), there's no
// speedy bonus at all, in any room (Chris, 20 Dec)
export const speedyOn = () => Globals.gameData?.showSpeedyTimer == true || getUnlockedIds().includes('speedytimer');

// Speedy-bonus time limit (ms) for a room
export function speedGoalFor(room = Globals.roomData) {
    if (!room) return 0;
    if (room.speedGoal > 0) return room.speedGoal; // 0 or unset: worked out from the enemies
    return room._speedGoal || 0;
}

// Fastest speedy clear of each room (kept between runs). A record belongs to the room as you played it:
// its template, size, layout and twist, so a bigger copy of a room, or the same room in the dark,
// keeps a record of its own.
export const recordKey = (room) => {
    const id = room?.templateId || room?.name || '';
    if (!id) return '';
    return [id, `${room.width || 800}x${room.height || 600}`, room.layout || '', room.modifier || ''].join('|');
};
export const speedyRecord = (room = Globals.roomData) => Save.json(KEYS.SPEEDY_RECORDS, {})[recordKey(room)];
// Logs a clear time; true when it beats the old record
export function logSpeedyRecord(ms, room = Globals.roomData) {
    const key = recordKey(room);
    if (!key) return false;
    const all = Save.json(KEYS.SPEEDY_RECORDS, {});
    if (all[key] !== undefined && all[key] <= ms) return false;
    all[key] = ms;
    Save.set(KEYS.SPEEDY_RECORDS, all);
    return true;
}

// Health of an enemy type, before it spawns
function templateHp(type, variant, mode) {
    const cfg = Globals.gameData?.enemyConfig || {};
    const hp = Globals.enemyTemplates?.[type]?.hp || 0;
    return hp * (cfg.variantStats?.[variant]?.hp || 1) * (mode === 'angry' ? cfg.modeStats?.angry?.hp || 1 : 1);
}

// The minions a gauntlet can have out at once have to be beaten too
function minionHp(spawner) {
    if (!spawner) return 0;
    const list = (spawner.spawns || []).map(s => typeof s === 'string' ? { type: s } : s);
    const each = list.length ? list.reduce((sum, s) => sum + templateHp(s.type, s.variant, s.mode), 0) / list.length : templateHp('grunt');
    return (spawner.maxMinions ?? 6) * each;
}

// Work out a room's speed goal from the enemies that just spawned (only if it sets none itself)
export function setAutoSpeedGoal(room = Globals.roomData, enemies = Globals.enemies) {
    const cfg = rewardsConfig().speedGoal;
    if (!room || room.speedGoal > 0 || room._speedGoal !== undefined || !cfg) return;
    const hp = (enemies || []).filter(e => e && !e.isDead && e.type !== 'ghost')
        .reduce((sum, e) => sum + (e.maxHp || e.hp || 0) + minionHp(e.spawner), 0);
    if (hp <= 0) return;
    // A bigger room takes longer to cross: the base time grows with the room's size (perArea, per 1280x720 room)
    const area = ((room.width || 1280) * (room.height || 720)) / (1280 * 720);
    const base = (cfg.base ?? 4000) * (1 + ((cfg.perArea ?? 0) * (area - 1)));
    const goal = waveHp => base + (cfg.perHp ?? 150) * waveHp;
    // Later waves of a rush haven't spawned yet, so go by their entries, plus the wait before each
    const later = rushWaves(room).slice(1).reduce((ms, wave) => ms + (room.rush.delay ?? 1500) + goal(wave.reduce((sum, g) =>
        sum + (g.count ?? 1) * ((g.modifiers?.hp ?? templateHp(g.type, g.variant, g.mode)) + minionHp(g.modifiers?.spawner || Globals.enemyTemplates?.[g.type]?.spawner)), 0)), 0);
    const round = cfg.roundTo || 1000;
    room._speedGoal = Math.round((goal(hp) + later) / round) * round;
}
