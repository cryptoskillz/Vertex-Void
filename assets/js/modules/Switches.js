import { boxSides } from './Glasses.js';
import { Globals } from './Globals.js';
import { Save, KEYS, getUpgrades, saveUpgrades } from './Persistence.js';
import { upgradeToken } from './Pickups.js';
import { log, spawnFloatingText, keyText } from './Utils.js';
import { SFX } from './Audio.js';
import { permanenceOn, ownsGunUpgrade, addGunUpgrades } from './Permanence.js';
import { perkLevel } from './Perks.js';
import { startEscape, canEscape, escaping, ghostLocked, switchHidden, updateEscape, drawEscape, puzzleBoxes, puzzleInert } from './Escape.js';
import { isMirroring, mirrorOf } from './ModifierEffects.js';

const UPGRADE_PAYMENT = 5; // shards per Space press, and per tick while Space is held

// Holding Space pays faster the longer it is held: payments come quicker (every 15 frames at first,
// every 4 after about 2.5 s) and get bigger (5 shards, doubling every 1.5 s, up to 100 a time)
export function holdSpeed(heldMs) {
    const secs = Math.max(0, heldMs) / 1000;
    return { payment: UPGRADE_PAYMENT * Math.min(20, 2 ** Math.floor(secs / 1.5)), every: Math.max(4, 15 - Math.floor(secs * 4.4)) };
}

export function spawnSwitches(roomData) {
    Globals.switches = [];
    if (!roomData) return;
    if (roomData.switches) spawnConfigSwitches(roomData.switches);
    addLockSwitch(roomData);
}

function spawnConfigSwitches(config) {
    let list = [];

    // Dictionary Support (Object of Objects)
    if (typeof config === 'object' && !Array.isArray(config) && config.x === undefined) {
        list = Object.values(config);
    }
    // Single Object
    else if (!Array.isArray(config)) {
        list = [config];
    }
    // Array
    else {
        list = config;
    }

    list.forEach(cfg => {
        if (!cfg.x || !cfg.y) return;
        if (cfg.permanence && !permanenceOn()) return; // only sold in Permanence Mode

        // Parse Reroll Cost Logic
        let startCost = 0;
        let increment = 0;
        if (cfg.reroll && typeof cfg.reroll === 'object') {
            startCost = cfg.reroll.cost || 0;
            increment = cfg.reroll.incrementCost || 0;
        } else {
            // Legacy / Simple support
            startCost = (cfg.rerollCost !== undefined) ? cfg.rerollCost : (cfg.defaultCost || 0);
            increment = 0;
        }

        let amountSpent = 0;
        if (cfg.action === 'upgrade' && cfg.modify && cfg.modify.attr) {
            const saved = Save.str(KEYS.UPGRADE_SPENT_PREFIX + cfg.modify.attr);
            if (saved !== null) amountSpent = parseInt(saved);
        }

        Globals.switches.push({
            x: cfg.x,
            y: cfg.y,
            size: cfg.size || 40,
            action: cfg.action || 'none',
            rerollCost: startCost,
            rerollIncrement: increment,
            shard: cfg.shard || 'green', // Default to green
            colour: cfg.colour || cfg.color || null, // Store custom color
            state: 'idle', // idle, active
            cooldown: 0,
            isPressed: false,
            // Upgrade stuff
            defaultCost: cfg.defaultCost || 1000,
            costGrowth: cfg.costGrowth || 2, // each level bought multiplies the price by this
            amountSpent: amountSpent,
            maxAllowed: cfg.maxAllowed || 99,
            item: cfg.item || null,
            modify: cfg.modify || null,
            name: cfg.name || ''
        });
    });
}

// --- Lock switch ---
// Every room that shuts its doors on you gets one (puzzle rooms too). While the doors are shut it stands up,
// ready: step on it and the escape chain starts (Escape.js). It goes down once the room is beaten (or
// escaped). The ghost's lock pushes it down like the doors, and then it can't be pressed. In a boss room it
// only shows for a pacifist (no gun, no bombs).
// Room JSON: "lockSwitch": false leaves it out, { "x", "y" } places it, and a switch in "switches"
// with "action": "lock" replaces it.
const LOCK_SWITCH_SIZE = 30;

// Will this room lock its doors when you walk in?
export function roomLocksDoors(room) {
    if (!room || room.type === 'trophy' || room._type === 'trophy' || room.isSecret) return false;
    const enemies = Array.isArray(room.enemies) ? room.enemies.length : Object.keys(room.enemies || {}).length;
    return enemies > 0 || !!room.rush?.waves?.length || !!room.isBoss || !!room.puzzle;
}

function addLockSwitch(room) {
    if (room.lockSwitch === false || !roomLocksDoors(room)) return;
    const own = Globals.switches.find(s => s.action === 'lock');
    if (own) return Object.assign(own, { locked: false, state: 'idle' });
    const spot = room.lockSwitch?.x && room.lockSwitch?.y ? room.lockSwitch : lockSwitchSpot(room);
    Globals.switches.push({
        x: spot.x, y: spot.y, size: room.lockSwitch?.size || LOCK_SWITCH_SIZE,
        action: 'lock', locked: false, state: 'idle', cooldown: 0, isPressed: false, name: 'LOCK'
    });
}

// As near a corner as it can be: clear of obstacles, chests, other switches, the door lanes and the
// portal in the middle of the room
function lockSwitchSpot(room) {
    const w = room.width || 800, h = room.height || 600, r = LOCK_SWITCH_SIZE / 2 + 12, edge = 45;
    const things = [...listOf(room.chests), ...Globals.switches].filter(t => t && t.x !== undefined);
    const parts = room.puzzle ? puzzleBoxes(room) : []; // clear of the puzzle (pads, tiles, targets, the cabinet...)
    const doorAt = d => room.doors?.[d] || {};
    const doors = [
        [doorAt('top').x ?? w / 2, 0], [doorAt('bottom').x ?? w / 2, h],
        [0, doorAt('left').y ?? h / 2], [w, doorAt('right').y ?? h / 2]
    ];
    const free = (x, y) =>
        !(room.obstacles || []).some(o => o && !o.destroyed && x + r > o.x && x - r < o.x + o.w && y + r > o.y && y - r < o.y + o.h) &&
        !things.some(t => Math.hypot(t.x - x, t.y - y) < r + (t.size || 40)) &&
        !parts.some(b => x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h);
    const fits = (x, y) => free(x, y) &&
        !(Math.abs(x - w / 2) < 110 + r && Math.abs(y - h / 2) < 130 + r) &&
        !doors.some(([dx, dy]) => Math.hypot(dx - x, dy - y) < 110);
    const corner = (x, y) => Math.min(x, w - x) + Math.min(y, h - y);
    let best = null;
    for (const ok of [fits, free]) { // a cramped room may have to use the middle
        for (let x = edge; x <= w - edge; x += 10) {
            for (let y = edge; y <= h - edge; y += 10) {
                if (ok(x, y) && (!best || corner(x, y) < corner(best.x, best.y))) best = { x, y };
            }
        }
        if (best) return best;
    }
    return { x: edge + 25, y: edge + 25 };
}

function listOf(config) {
    if (!config) return [];
    if (Array.isArray(config)) return config;
    return config.x === undefined ? Object.values(config) : [config];
}

function updateLockSwitch(s) {
    if (s.hold) return; // something else has it (the boss rush finale)
    const locked = !!(Globals.isRoomLocked && Globals.isRoomLocked());
    const ghost = ghostLocked();
    if (locked !== s.locked) {
        s.locked = locked;
        s.state = locked ? 'active' : 'idle';
        if (locked) SFX.roomLock?.(); else SFX.roomUnlock?.();
        log(locked ? "Lock switch: doors locked" : "Lock switch: doors open");
    } else if (ghost !== !!s.ghost && locked) {
        if (ghost) SFX.roomLock?.(); else SFX.roomUnlock?.(); // down like the doors, and back up when she lets go
    }
    s.ghost = ghost;
    // In a boss room while you can fight it's there but pressed down, like the doors; it rises once you're unarmed
    const hidden = switchHidden(Globals.roomData, s);
    if (s.hidden !== undefined && hidden !== s.hidden && locked && !ghost) { if (hidden) SFX.roomLock?.(); else SFX.roomUnlock?.(); }
    s.hidden = hidden;
    // Up while the room is locked (or when it came to you, shut in): step on it to start the escape chain
    const inert = !s.pocket && puzzleInert(Globals.roomData); // a puzzle that can still be done
    if (s.inert !== undefined && inert !== s.inert && locked && !ghost) { if (inert) SFX.roomLock?.(); else SFX.roomUnlock?.(); }
    s.inert = inert;
    s.down = !(locked || s.pocket) || ghost || inert || s.hidden || escaping() || !!Globals.roomData?._escape;
    s.isPressed = standingOn(s);
    const settled = !s.brought || Date.now() - s.brought > 600; // (brought to you: under your feet, so a moment first)
    if (s.isPressed && settled && !s.down && !s.hidden && s.cooldown <= 0 && canEscape(Globals.roomData, !!s.pocket)) {
        s.cooldown = 30;
        startEscape(Globals.roomData, { pocket: !!s.pocket });
        s.down = true;
    }
}

// A plain floor plate in muted colours: no icon or label, so it sits quietly in the room
function drawLockSwitch(ctx, s) {
    const { x, y, size } = s; // (a boss room while you can fight: drawn pressed down, s.down)
    // The finale drives it itself (down, or up and bright red to be hit); otherwise it's up while it can be used
    const locked = s.hold ? s.hold !== 'armed' : s.down !== false;
    const offset = locked ? 0 : -3;
    const ready = !s.hold && !locked; // up: step on it to get out
    const colour = s.hold === 'armed' ? `rgb(${200 + 40 * Math.sin(Date.now() / 200)}, 50, 40)` : ready ? '#b0472f' : s.ghost ? '#3a1d1a' : '#2a5e3d';
    if (!locked) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(x - size / 2 + 3, y - size / 2 + 3, size, size);
    }
    boxSides(ctx, x - size / 2, y - size / 2 + offset, size, size, colour, locked ? 3 : 8);
    ctx.fillStyle = colour;
    ctx.fillRect(x - size / 2, y - size / 2 + offset, size, size);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.strokeRect(x - size / 2, y - size / 2 + offset, size, size);
}

// Is the player standing on a switch that Space buys from?
export function onUpgradeSwitch() {
    const p = Globals.player;
    return !!p && Globals.switches.some(s => s.action === 'upgrade' && Math.hypot(p.x - s.x, p.y - s.y) < s.size);
}

// You, or your mirror copy in a mirror room, standing on a switch (Chris: the mirror presses switches too)
function standingOn(s) {
    const p = Globals.player;
    if (!p) return false;
    if (Math.hypot(p.x - s.x, p.y - s.y) < s.size) return true;
    if (!isMirroring()) return false;
    const m = mirrorOf(p);
    return Math.hypot(m.x - s.x, m.y - s.y) < s.size;
}

export function updateSwitches() {
    updateEscape();
    Globals.switches.forEach(s => {
        if (s.cooldown > 0) s.cooldown--;
        if (s.action === 'lock') return updateLockSwitch(s);

        // Collision with Player
        const p = Globals.player;
        if (!p) return;

        const dist = Math.hypot(p.x - s.x, p.y - s.y);

        // Visual Press State (Down if player is on it)
        s.isPressed = (dist < s.size);
        // Your mirror copy presses switches too (not the ones you buy from: that takes Space)
        if (s.action !== 'upgrade' && !s.isPressed && standingOn(s)) s.isPressed = true;

        // Upgrades: standing on one only selects it. Space pays, and holding Space keeps paying.
        // Space must go down while on the switch, so walking over with it held spends nothing.
        if (s.action === 'upgrade') {
            // How long Space has been held on it: the longer, the faster it pays (see holdSpeed)
            s.heldSince = Globals.spaceHeld && s.isPressed && s.ready ? (s.heldSince || Date.now()) : 0;
            if (!Globals.spaceHeld) s.ready = s.isPressed;
            else if (!s.isPressed) s.ready = false;
            else if (s.ready && s.cooldown <= 0 && !handleUpgradeSwitch(s)) s.ready = false; // couldn't pay: wait for a new press
            if (!s.isPressed) s.state = 'idle';
            return;
        }

        // Activation Distance (Step on)
        if (s.isPressed && s.state === 'idle' && s.cooldown <= 0) {
            activateSwitch(s);
        }

        // Reset if stepped off
        if (!standingOn(s) && dist > s.size + 10 && s.state === 'active') {
            s.state = 'idle';
        }
    });
}

function activateSwitch(s) {
    // Check Cost
    if (s.rerollCost > 0) {
        const cost = s.rerollCost;
        const shardType = s.shard || 'green';
        const inventoryKey = shardType === 'red' ? 'redShards' : 'greenShards';
        const currentShards = Globals.player.inventory[inventoryKey] || 0;

        if (currentShards < cost) {
            spawnFloatingText(s.x, s.y, cost + " " + shardType.toUpperCase() + " Shards!", "#e74c3c"); // Red Text
            s.cooldown = 60;
            SFX.cantDoIt()
            return;
        }

        Globals.player.inventory[inventoryKey] -= cost;
        // Determine color for floating text based on shard type
        const floatColor = shardType === 'red' ? '#e74c3c' : '#2ecc71';
        spawnFloatingText(s.x, s.y - 10, "-" + cost, floatColor);

        // Increment Cost handling
        if (s.rerollIncrement > 0) {
            if (s.rerollIncrement <= 1) {
                // Percentage (e.g. 1 = 100%, 0.1 = +10%)
                const newCost = cost * (1 + s.rerollIncrement);
                s.rerollCost = Math.round(newCost);
                // Ensure it always increases by at least 1
                if (s.rerollCost <= cost) s.rerollCost = cost + 1;
            } else {
                // Flat addition
                s.rerollCost = cost + s.rerollIncrement;
            }
        }
    }

    s.state = 'active';
    s.cooldown = 60; // 1 second debounce
    SFX.doorUnlocked(); // Click sound
    log("Switch Activated:", s.action);

    if (s.action === 'shop') {
        try {
            rerollShop(s);
        } catch (e) {
            console.error("Reroll failed", e);
        }
    }
}

function rerollShop(s) {
    // Reroll Logic
    // 1. Find all chests
    // 2. Assign new random item
    // 3. Reset state logic

    const allItems = window.allItemTemplates || Globals.itemTemplates; // Ensure consistent access
    // Filter for valid spawnable items only

    // User requested active check for shop items
    const pool = Array.isArray(allItems) ? allItems.filter(i =>
        i && i.location &&
        i.spawnable !== false &&
        i.type !== 'unlock' &&
        i.rarity !== 'special' &&
        (!i.purchasable || i.purchasable.active !== false)
    ) : []; // Handle if itemTemplates is object not array? logic implies array.

    if (pool.length === 0) {
        spawnFloatingText(s.x, s.y, "No Items!", "red");
        return;
    }

    let rerolledCount = 0;
    Globals.chests.forEach(chest => {
        // Validation
        if (!chest || !chest.config || typeof chest.config !== 'object') return;

        // Decide what chests to reroll. All of them?
        // Only "Shop" chests usually. 
        // But we don't have a "shop type" on chest.
        // Assuming all chests in a "Shop Room" are shop items.

        // Pick random item
        const item = pool[Math.floor(Math.random() * pool.length)];

        if (item && item.location) {
            // Update Chest Config
            // We need to support 'contains' as an array
            chest.config.contains = [item.location];

            // Name Update (Optional, will be resolved on Interaction/Draw ideally, but we have helper in Chests.js)
            if (item.name) chest.config.name = item.name;

            // Reset State
            chest.state = 'closed';

            // Update Cost and Lock
            if (item.purchasable && item.purchasable.active) {
                // Determine Unlock Type based on purchaseType
                // Chests.js expects 'greenshards', 'redshards', or 'key'
                let uType = item.purchasable.purchaseType || 'greenshards';
                // Normalize if needed, but Chests.js handles 'green' includes

                chest.locked = true;
                chest.config.locked = {
                    unlockType: uType,
                    cost: item.purchasable.cost || 0
                };

                // Cleanup old simple cost if any
                delete chest.config.cost;
                delete chest.config.purchaseType;
            } else {
                // Free item?
                chest.locked = false;
                delete chest.config.locked;
                delete chest.config.cost;
            }

            rerolledCount++;
            spawnFloatingText(chest.x, chest.y - 20, "Restocked!", "#2ecc71");
        }
    });

    if (rerolledCount > 0) {
        spawnFloatingText(s.x, s.y - 20, "SHOP REROLLED", "#f1c40f");
    } else {
        spawnFloatingText(s.x, s.y - 20, "Nothing to reroll", "#95a5a6");
    }
}

// What the player has of the thing an upgrade switch sells
function currentValue(s) {
    // (counting one bought but still on the floor)
    const bought = getUpgrades(true).filter(u => u.type === s.modify.type && u.attr === s.modify.attr);
    if (s.modify.type === 'gun') return bought.length > 0;
    if (s.modify.type === 'perk') return bought.length;
    let value = Globals.player;
    for (const p of s.modify.attr.split('.')) {
        if (value[p] === undefined) return 0;
        value = value[p];
    }
    return value;
}

// Each level of an upgrade moves up a class and costs more than the last
export const UPGRADE_CLASSES = [
    { name: 'COMMON', colour: '#bdc3c7' },
    { name: 'UNCOMMON', colour: '#2ecc71' },
    { name: 'RARE', colour: '#3498db' },
    { name: 'EPIC', colour: '#9b59b6' },
    { name: 'LEGENDARY', colour: '#f1c40f' }
];

// How many of this upgrade have been bought already (the next one is that level + 1)
export function upgradeLevel(s) {
    if (!s.modify || !s.modify.attr) return 0;
    return getUpgrades(true).filter(u => u.type === (s.modify.type || 'player') && u.attr === s.modify.attr).length;
}

// The class of the next level: common, uncommon, rare, epic, then legendary for the rest
export function upgradeClass(s) {
    return UPGRADE_CLASSES[Math.min(upgradeLevel(s), UPGRADE_CLASSES.length - 1)];
}

// What the next level costs: the base price, times costGrowth (default 2) for each class it has gone up.
// It stops rising at legendary, so the open-ended ones (max health and so on) stay buyable.
export function upgradeCost(s) {
    const growth = s.costGrowth || 2;
    const steps = Math.min(upgradeLevel(s), UPGRADE_CLASSES.length - 1);
    return Math.round(s.defaultCost * Math.pow(growth, steps));
}

// One payment towards an upgrade. Returns false if nothing was paid.
function handleUpgradeSwitch(s) {
    // 1. Check if maxed
    if (s.modify && s.modify.attr) {
        const currentVal = currentValue(s);

        let isMaxed = false;
        if (typeof currentVal === 'boolean') {
            isMaxed = currentVal === true;
        } else {
            isMaxed = currentVal >= s.maxAllowed;
        }

        if (isMaxed) {
            spawnFloatingText(s.x, s.y - 20, "MAX LEVEL REACHED", "#95a5a6");
            s.cooldown = 60;
            if (SFX && SFX.cantDoIt) SFX.cantDoIt();
            return false;
        }
    }

    // 2. Define payment
    const shardType = s.shard || 'red';
    const inventoryKey = shardType === 'red' ? 'redShards' : 'greenShards';
    const speed = holdSpeed(s.heldSince ? Date.now() - s.heldSince : 0);
    let payment = speed.payment;
    let currentShards = Globals.player.inventory[inventoryKey] || 0;

    // Cap payment by how much they actually HAVE and what's left to pay
    const cost = upgradeCost(s);
    let remainingToPay = cost - s.amountSpent;
    payment = Math.min(payment, remainingToPay);

    if (currentShards < payment && currentShards > 0) {
        payment = currentShards; // Let them pay what they have
    }

    if (currentShards <= 0 || payment <= 0) {
        spawnFloatingText(s.x, s.y, `Need ${shardType.toUpperCase()} Shards!`, "#e74c3c");
        s.cooldown = 60;
        if (SFX && SFX.cantDoIt) SFX.cantDoIt();
        return false;
    }

    // Deduct
    Globals.player.inventory[inventoryKey] -= payment;
    s.amountSpent += payment;

    // Also deduct from permanent banked currency
    const bankKey = `currency_${shardType}`;
    let bankedCurrency = Save.int(bankKey);
    bankedCurrency = Math.max(0, bankedCurrency - payment);
    Save.set(bankKey, bankedCurrency);

    const floatColor = shardType === 'red' ? '#e74c3c' : '#2ecc71';
    spawnFloatingText(s.x, s.y - 10, "-" + payment, floatColor);

    // Save
    if (s.modify && s.modify.attr) {
        Save.set(KEYS.UPGRADE_SPENT_PREFIX + s.modify.attr, s.amountSpent);
    }

    s.state = 'active';
    s.cooldown = speed.every; // Time between payments while Space is held (shorter the longer it is)
    if (SFX && SFX.doorUnlocked) SFX.doorUnlocked();

    // 3. Check if condition met to drop item
    if (s.amountSpent >= cost) {
        s.amountSpent = 0;
        if (s.modify && s.modify.attr) {
            Save.set(KEYS.UPGRADE_SPENT_PREFIX + s.modify.attr, 0);

            // Apply permanent stat bonus via array
            let upgrades = [];
            try {
                upgrades = getUpgrades();
            } catch (e) {
                upgrades = [];
            }

            // Determine what value to store. If 'value' is explicitly set (e.g. true/false/string), use it.
            // Otherwise default back to the old amount parser behavior.
            let upgradeValue = s.modify.value !== undefined ? s.modify.value : (parseFloat(s.modify.amount) || 1);

            const bought = {
                type: s.modify.type || 'player',
                attr: s.modify.attr,
                value: upgradeValue
            };
            // No item of its own (perks, gun modifiers): it spawns for you to pick up, and works from then
            if (!s.item) Object.assign(bought, { pending: true, id: `${bought.attr}-${Date.now()}` });
            upgrades.push(bought);

            saveUpgrades(upgrades);
            if (bought.pending) Globals.groundItems.push(upgradeToken(s, bought.id));
            log("Added permanent upgrade to array:", bought);
        }

        spawnFloatingText(s.x, s.y - 30, "UPGRADE COMPLETE!", "#f1c40f");
        if (SFX && SFX.purchase) SFX.purchase(); // Assuming purchase SFX exists

        // Spawn Item
        if (s.item) {
            const path = s.item.startsWith('/') ? s.item : `/${s.item}`;
            fetch(`${path}`)
                .then(r => r.json())
                .then(data => {
                    data.location = s.item;
                    Globals.groundItems.push({
                        x: s.x,
                        y: s.y + 60,
                        data: data,
                        roomX: Globals.player.roomX,
                        roomY: Globals.player.roomY,
                        vx: 0, vy: 0,
                        solid: true, moveable: true, friction: 0.9, size: 15,
                        floatOffset: Math.random() * 100
                    });
                })
                .catch(e => console.error("Upgrade item fetch failed", e));
        }

        // Apply visual cooldown so it doesn't instantly retrigger while they pick it up
        s.cooldown = 120;
    }
    return true;
}

// The words under a switch, and whether an upgrade switch has nothing left to sell
export function switchLabel(s) {
    let label = s.action === 'shop' ? "REROLL" : "SWITCH";
    let isMaxed = false;
    if (s.action === 'upgrade' && s.modify && s.modify.attr) {
        label = s.name;
        const currentVal = currentValue(s);
        if (s.modify.type === 'perk' && s.maxAllowed > 1) label += ` ${currentVal}/${s.maxAllowed}`;
        isMaxed = typeof currentVal === 'boolean' ? currentVal === true : currentVal >= s.maxAllowed;
        if (isMaxed) label = `${s.name} MAXED`; // what you maxed, not just that you did
    } else if (s.rerollCost > 0 && s.action !== 'upgrade') {
        label += ` (${s.rerollCost} Shards)`;
    }
    return { label, isMaxed };
}

export function drawSwitches() {
    const ctx = Globals.ctx;
    ctx.save();
    drawEscape(ctx);
    Globals.switches.forEach(s => {
        if (s.action === 'lock') return drawLockSwitch(ctx, s);
        const x = s.x;
        const y = s.y;
        const size = s.size;
        const isActive = s.state === 'active';
        const isDepressed = isActive || s.isPressed;

        // Depression Offset: Idle = -4px (Up), Active = 0px (Flush)
        const offset = isDepressed ? 0 : -4;

        // Shadow (if raised)
        if (!isDepressed) {
            ctx.fillStyle = 'rgba(0,0,0,0.3)';
            ctx.fillRect(x - size / 2 + 4, y - size / 2 + 4, size, size);
        }

        // Main Plate Color (User Custom or Default Red/Green)
        const btnColor = isActive ? '#27ae60' : (s.colour || s.color || '#c0392b');

        // Fill
        boxSides(ctx, x - size / 2, y - size / 2 + offset, size, size, btnColor, isDepressed ? 4 : 12);
        ctx.fillStyle = btnColor;
        ctx.fillRect(x - size / 2, y - size / 2 + offset, size, size);

        // Border (Thick, darker - mimicking the snippet's style)
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)'; // Generic darkening for border
        ctx.strokeRect(x - size / 2, y - size / 2 + offset, size, size);
        // An upgrade's edge shows the class of its next level
        if (s.action === 'upgrade' && !switchLabel(s).isMaxed && s.modify && s.modify.attr) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = upgradeClass(s).colour;
            ctx.strokeRect(x - size / 2 + 2, y - size / 2 + offset + 2, size - 4, size - 4);
        }

        // Label
        ctx.font = "15px 'Press Start 2P'";
        ctx.fillStyle = "white";
        ctx.textAlign = "center";

        const isUpgrade = s.action === 'upgrade';
        const { label, isMaxed } = switchLabel(s);

        // Slide a label sideways if it would run off the edge of the room
        const drawLabel = (text, ly) => {
            const half = ctx.measureText(text).width / 2 + 5;
            ctx.fillText(text, Math.max(half, Math.min(Globals.canvas.width - half, x)), ly);
        };
        if (isUpgrade && !isMaxed) {
            drawLabel(label, y + size / 2 + 12);
            const cls = upgradeClass(s);
            ctx.fillStyle = cls.colour;
            drawLabel(`${cls.name} ${s.amountSpent}/${upgradeCost(s)}`, y + size / 2 + 24);
            if (s.isPressed) {
                ctx.fillStyle = '#f1c40f';
                drawLabel(keyText('Press SPACE'), y - size / 2 - 8);
            }
        } else {
            drawLabel(label, y + size / 2 + 18);
        }
    });
    ctx.restore();
}
