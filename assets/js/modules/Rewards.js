// Room rewards, scaled by how hard the room is.
// game.json "rewards" holds:
//   roomClear.tiers  - drop tables by room hardness ({ maxHardness, ...drop table }); used when a room
//                      has no "item" table of its own (a room's "item" still wins, e.g. the treasure room;
//                      an all-zero "item" counts as none). Hardness 0 rooms get nothing.
//   hardnessScale    - how the bonus tables (speedy, perfect, noDamage, shooter) scale with hardness:
//                      chances above common are multiplied by 1 + (hardness - pivot) * perPoint, clamped to [min, max]
//   bonuses          - per-room bonuses { speedy|perfect|noDamage|shooter: { mult, maxDrop } } built from roomClear.tiers
//   key              - key bonus table; a room's "keyBonus" multiplies its chances
//   speedGoal        - when a room sets no speedGoal (or 0): base + perHp * the room's total enemy hp (ms)
import { Globals } from './Globals.js';

const RARITIES = ['common', 'uncommon', 'rare', 'legendary'];

const rewardsConfig = () => Globals.gameData?.rewards || {};
export const roomHardness = (room = Globals.roomData) => Number(room?.hardness) || 0;

// The drop table for clearing a room
export function roomClearDrops(room = Globals.roomData) {
    if (!room) return null;
    // A room's own table wins, unless it's all zeros (the editor's default): then use the tiers
    const own = room.item && ['common', 'uncommon', 'rare', 'legendary'].some(r => (room.item[r]?.dropChance || 0) > 0 && (room.item[r]?.count ?? 1) > 0);
    if (own || room.item?.special?.item) return room.item;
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

// Speedy-bonus time limit (ms) for a room
export function speedGoalFor(room = Globals.roomData) {
    if (!room) return 0;
    if (room.speedGoal > 0) return room.speedGoal; // 0 or unset: worked out from the enemies
    return room._speedGoal || 0;
}

// Work out a room's speed goal from the enemies that just spawned (only if it sets none itself)
export function setAutoSpeedGoal(room = Globals.roomData, enemies = Globals.enemies) {
    const cfg = rewardsConfig().speedGoal;
    if (!room || room.speedGoal > 0 || room._speedGoal !== undefined || !cfg) return;
    const hp = (enemies || []).filter(e => e && !e.isDead && e.type !== 'ghost')
        .reduce((sum, e) => sum + (e.maxHp || e.hp || 0), 0);
    if (hp <= 0) return;
    const round = cfg.roundTo || 1000;
    room._speedGoal = Math.round(((cfg.base ?? 4000) + (cfg.perHp ?? 150) * hp) / round) * round;
}
