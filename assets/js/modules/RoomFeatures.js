// Things to find in a room, and the optional side rooms.
//   "treasure": [{ x, y }]          - a pickup waiting at each spot, the first time you come in. The hand-made
//                                     rooms put these behind crates (worth a bomb) or in spikes (worth a risk).
//   item room   "stands": [{ x, y }] - one item on each stand. Take one and the others are gone: a choice.
//               "standRarity": [...]   the rarity of each stand's item (falls back to commoner ones)
//   sacrifice   "altar": { x, y, size, uses } - step on it and it takes a heart (never your last) and pays
//                                     you, better each time, until it has been used "uses" times
//   challenge   an ordinary fight in waves (its "rush"), with a better room-clear table ("item"). Optional:
//               it is a side room off the path, and its door is marked (see drawDoorMarks).
import { Globals } from './Globals.js';
import { SFX } from './Audio.js';
import { log, spawnFloatingText } from './Utils.js';
import { dropPool, pickDrop, spawnCurrencyShard } from './Pickups.js';

const RARITIES = ['common', 'uncommon', 'rare', 'legendary'];
export const VANISH_MS = 900; // how long an item you didn't choose takes to go

// An item from the first pool that has one, starting at `rarity` and getting commoner
function pickItem(rarity, avoid = []) {
    for (let i = RARITIES.indexOf(rarity); i >= 0; i--) {
        const item = pickDrop(dropPool(RARITIES[i]), avoid);
        if (item) return { ...item, rarity: RARITIES[i] };
    }
    return null;
}

function dropAt(item, x, y, extra = {}) {
    Globals.groundItems.push({
        x, y, data: item,
        roomX: Globals.player.roomX, roomY: Globals.player.roomY,
        vx: 0, vy: 0, friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100,
        ...extra,
    });
}

// Coming into a room. firstVisit: you have not been in it before this level.
export function enterRoomFeatures(room = Globals.roomData, firstVisit = true) {
    if (!room || !firstVisit) return;
    (room.treasure || []).forEach(spot => {
        const item = pickItem('uncommon');
        if (item) dropAt(item, spot.x, spot.y, { treasure: true });
    });
    if (Array.isArray(room.stands) && room.stands.length) {
        const chosen = [];
        room.stands.forEach((stand, i) => {
            const item = pickItem(room.standRarity?.[i] || 'rare', chosen);
            if (!item) return;
            chosen.push(item);
            dropAt(item, stand.x, stand.y, { stand: { x: stand.x, y: stand.y }, choice: 'stands' });
        });
        room._choices = chosen.length;
    }
}

const onAltar = (room, p) => {
    const a = room.altar, half = (a.size || 80) / 2;
    return Math.abs(p.x - a.x) < half && Math.abs(p.y - a.y) < half;
};

// The altar's payout for its nth use (1, 2, ...): shards at first, then items, better each time
function sacrificeReward(room, n) {
    const a = room.altar;
    const rarity = n <= 1 ? null : RARITIES[Math.min(3, Math.floor((n - 1) / 1.5))];
    if (!rarity) {
        spawnCurrencyShard(a.x, a.y + 70, 'green', 10);
        return;
    }
    const item = pickItem(rarity);
    if (item) dropAt(item, a.x + (Math.random() - 0.5) * 60, a.y + 80, { vy: 2 });
}

export function updateRoomFeatures() {
    const room = Globals.roomData, p = Globals.player;
    if (!room || !p) return;

    // Items on stands stay on their stands
    Globals.groundItems.forEach(it => { if (it.stand) { it.x = it.stand.x; it.y = it.stand.y; it.vx = 0; it.vy = 0; } });

    // A choice: once one stand item has been taken, the rest go. Each one you didn't pick spins up off its
    // stand, shrinking and fading in a trail of gold sparks (drawn in drawItems), then is gone.
    if (room._choices && !room._chosen) {
        const left = Globals.groundItems.filter(it => it.choice === 'stands');
        if (left.length < room._choices) {
            room._chosen = true;
            const now = Date.now();
            left.forEach(it => { it.vanishing = now; delete it.stand; });
            if (left.length) spawnFloatingText(left[0].x, left[0].y - 30, 'the other one is gone.', '#bbb');
        }
    }
    if (room._chosen) {
        const now = Date.now();
        Globals.groundItems = Globals.groundItems.filter(it => {
            if (it.choice !== 'stands') return true;
            if (!it.vanishing) return false; // (one saved while it was going, when you left the room)
            const p = (now - it.vanishing) / VANISH_MS;
            if (p < 1 && Math.random() < 0.6) {
                Globals.particles?.push({ x: it.x + (Math.random() - 0.5) * 20, y: it.y - 50 * p, vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 2, life: 1, maxLife: 0.5, size: 2 + Math.random() * 2, color: Math.random() < 0.5 ? '#f1c40f' : '#fff6c0' });
            }
            if (p >= 1) {
                for (let i = 0; i < 14; i++) Globals.particles?.push({ x: it.x, y: it.y - 50, vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, life: 1, maxLife: 0.6, size: 3, color: '#f1c40f' });
                SFX.click?.(0.3);
            }
            return p < 1;
        });
    }

    // The altar
    if (room.altar) {
        const a = room.altar;
        const used = room._altarUses || 0;
        const on = onAltar(room, p);
        if (on && !room._onAltar && used < (a.uses ?? 6)) {
            room._onAltar = true;
            if ((p.hp || 0) <= 1) {
                spawnFloatingText(a.x, a.y - 60, 'not that one. you need it.', '#c0392b');
                SFX.doorLocked?.();
            } else {
                p.hp -= 1;
                p.tookDamageInRoom = true;
                SFX.playerHit(0.3);
                room._altarUses = used + 1;
                for (let i = 0; i < 16; i++) Globals.particles?.push({ x: p.x, y: p.y, vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5, life: 1, maxLife: 0.7, size: 3, color: '#8e0000' });
                sacrificeReward(room, room._altarUses);
                log(`Sacrifice ${room._altarUses}`);
                if (room._altarUses >= (a.uses ?? 6)) spawnFloatingText(a.x, a.y - 60, 'enough.', '#c0392b');
            }
        } else if (!on) {
            room._onAltar = false;
        }
    }
}

export function drawRoomFeatures() {
    const room = Globals.roomData, ctx = Globals.ctx;
    if (!room || !ctx) return;
    (room.stands || []).forEach(s => {
        // A small stone pedestal
        ctx.fillStyle = '#4a3b30';
        ctx.fillRect(s.x - 26, s.y - 10, 52, 34);
        ctx.fillStyle = '#6b5644';
        ctx.fillRect(s.x - 30, s.y - 16, 60, 10);
        ctx.strokeStyle = room._chosen ? '#333' : 'rgba(241, 196, 15, 0.6)';
        ctx.lineWidth = 2;
        ctx.strokeRect(s.x - 30, s.y - 16, 60, 40);
    });
    if (room.altar) {
        const a = room.altar, half = (a.size || 80) / 2;
        const spent = (room._altarUses || 0) >= (a.uses ?? 6);
        const pulse = 0.5 + 0.3 * Math.sin(Date.now() / 300);
        ctx.fillStyle = spent ? '#2b2b2b' : '#3a0d0d';
        ctx.fillRect(a.x - half, a.y - half, half * 2, half * 2);
        ctx.strokeStyle = spent ? '#444' : `rgba(192, 57, 43, ${pulse})`;
        ctx.lineWidth = 3;
        ctx.strokeRect(a.x - half + 1.5, a.y - half + 1.5, half * 2 - 3, half * 2 - 3);
        // Spikes on the altar
        ctx.fillStyle = spent ? '#555' : '#b8c0c8';
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
            const x = a.x - half + 14 + i * (half * 2 - 28) / 2, y = a.y - half + 14 + j * (half * 2 - 28) / 2;
            ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x + 6, y + 6); ctx.lineTo(x - 6, y + 6); ctx.fill();
        }
    }
}

// The side rooms' doors are marked from the room next door: gold for an item room, red for a challenge,
// dark red for a sacrifice
const MARK = { item: '#f1c40f', challenge: '#e74c3c', sacrifice: '#8e0000' };
export function drawDoorMarks(doors, size, thickness) {
    const ctx = Globals.ctx, W = Globals.canvas.width, H = Globals.canvas.height;
    Object.entries(doors || {}).forEach(([dir, door]) => {
        if (!door?.active || door.hidden || !MARK[door.leadsTo]) return;
        const dx = door.x ?? W / 2, dy = door.y ?? H / 2, pad = 6;
        const r = dir === 'top' ? [dx - size / 2, 0, size, thickness]
            : dir === 'bottom' ? [dx - size / 2, H - thickness, size, thickness]
                : dir === 'left' ? [0, dy - size / 2, thickness, size]
                    : [W - thickness, dy - size / 2, thickness, size];
        ctx.save();
        ctx.strokeStyle = MARK[door.leadsTo];
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(Date.now() / 250);
        ctx.lineWidth = 3;
        ctx.strokeRect(r[0] - pad, r[1] - pad, r[2] + pad * 2, r[3] + pad * 2);
        ctx.restore();
    });
}
