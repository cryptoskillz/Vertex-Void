// Pickups.js - Pickups: ground items, picking them up, gun modifiers, unlock drops, room rewards and currency shards.
// Moved out of Entities.js unchanged (Dec 2026).
import { drawSides } from './Glasses.js';
import { addGunUpgrades } from './Permanence.js';
import { boostShards, luckyChance, magnetRange } from './Perks.js';
import { turnOnMusic, turnOnSound } from './Unlocks.js';
import { Globals } from './Globals.js';
import { emit, EVENTS } from './Events.js';
import { log, spawnFloatingText, keyText } from './Utils.js';
import { SFX } from './Audio.js';
import { JSON_PATHS, INVENTORY_DEFAULTS } from './Constants.js';
import { gunId, bombId, itemId, saveLoadout, Save, KEYS, getUnlockedIds, saveUnlockedIds, getUnlocks, saveUnlocks, claimUpgrades } from './Persistence.js';

// Tell the player an item can't be taken: sound, a short shake of the item and a label,
// so it still reads when sound is off.
export const CANT_PICKUP_SHAKE_MS = 400;
export function cantPickUp(item, reason) {
    item.pickingUp = false;
    const now = Date.now();
    if (item.cantPickupAt && now - item.cantPickupAt < CANT_PICKUP_SHAKE_MS) return; // don't spam while Space is held
    item.cantPickupAt = now;
    if (SFX && SFX.cantPickup) SFX.cantPickup();
    // Pushed directly: spawnFloatingText skips new text while any other text is showing
    Globals.floatingTexts = Globals.floatingTexts.filter(ft => ft.cantPickupFor !== item);
    Globals.floatingTexts.push({
        x: item.x, y: item.y - 30, text: reason, color: "#e74c3c", type: "normal",
        life: 1.0, vy: -0.6, cantPickupFor: item,
    });
}

export async function pickupItem(item, index) {


    if (item.pickingUp) return; // Debounce
    item.pickingUp = true;

    const data = item.data;
    const type = data.type;

    // Helper to Remove Item
    const removeItem = () => {
        const idx = Globals.groundItems.indexOf(item);
        if (idx !== -1) Globals.groundItems.splice(idx, 1);
        emit(EVENTS.ITEM_PICKED_UP, { item: data });
    };

    // DEBUG TRACE
    log("PickupItem:", { type, data });

    // An upgrade bought in the upgrade room: it works from now on
    if (type === 'upgrade') {
        const [u] = claimUpgrades(data.upgradeId);
        if (u?.type === 'gun') addGunUpgrades(Globals.gun);
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, `${data.name}!`, '#f1c40f');
        if (SFX.pickup) SFX.pickup();
        removeItem();
        return true;
    }

    // --- SIMPLE ITEMS (Sync) ---
    // Shards are handled in updateItems, but safety check here
    if (type === 'shard') {
        const amount = data.amount || 1;
        if (data.shardType === 'red') {
            const current = Globals.player.inventory.redShards || 0;
            const max = Globals.player.inventory.maxRedShards || 500;
            Globals.player.inventory.redShards = Math.min(max, current + amount);
            Save.set(KEYS.CURRENCY_RED, Globals.player.inventory.redShards);
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, `+${amount} RED`, "#e74c3c");
        } else {
            const current = Globals.player.inventory.greenShards || 0;
            const max = Globals.player.inventory.maxGreenShards || 100;
            const newVal = Math.min(max, current + amount);
            log(`Picking up Green Shard. Current: ${current}, Max: ${max}, New: ${newVal}`);
            Globals.player.inventory.greenShards = newVal;
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, `+${amount} GREEN`, "#2ecc71");
        }
        if (Globals.audioCtx.state !== 'suspended' && SFX.coin) SFX.coin();
        removeItem();
        return;
    }

    if (type === 'modifier' && data.modifiers && data.modifiers.hp) {
        if (Globals.player.hp >= Globals.player.maxHp) {
            cantPickUp(item, "HP FULL");
            return; // Full HP
        }
        Globals.player.hp = Math.min(Globals.player.maxHp, Globals.player.hp + (data.modifiers?.hp ? parseInt(data.modifiers.hp) : (data.value || 1)));
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "+HP", "red");
        if (SFX && SFX.pickup) SFX.pickup();
        removeItem();
        return;
    }

    if (type === 'ammo') {
        if (Globals.player.ammoMode === 'finite' || Globals.player.ammoMode === 'reload') {
            const amount = data.amount || 20;
            if (Globals.player.ammoMode === 'reload') {
                Globals.player.reserveAmmo += amount;
            } else {
                Globals.player.ammo += amount;
            }
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, `+${amount} AMMO`, "green");
            if (SFX && SFX.pickup) SFX.pickup();
            removeItem();
            return;
        }
        // Infinite ammo - don't pick up
        cantPickUp(item, "AMMO NOT NEEDED");
        return;
    }

    if (type === 'unlock') {
        // UNIFY ALL UNLOCKS TO BE IMMEDIATE
        // Original "Queue for Portal" logic is deprecated in favor of immediate gratification.

        // 1. Persist
        const history = getUnlockedIds();
        if (!history.includes(data.unlockId)) {
            history.push(data.unlockId);
            saveUnlockedIds(history);
        }

        // 2. Notification
        const displayName = (data.name || data.unlockId).toUpperCase().replace(/_/g, ' ');
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, `UNLOCKED: ${displayName}`, "#2ecc71");

        const details = data.details || data;

        if (details.instantTrigger) {

            // Apply the override immediately
            if (Globals.saveUnlockOverride && details.json && details.attr && details.value !== undefined) {
                Globals.saveUnlockOverride(details.json, details.attr, details.value);
                log(`Instant Unlock Triggered: ${details.attr} = ${details.value}`);
            }

            // Persistence for Instant ID
            const detailID = details.unlock || data.unlockId;
            let historyUpdated = false;

            if (detailID && !history.includes(detailID)) {
                history.push(detailID);
                historyUpdated = true;
                log(`Instant Unlock Detail ID Saved: ${detailID}`);
            }

            // Fix: Also save the Manifest ID (data.unlockId) if different, to prevent respawning
            if (data.unlockId && data.unlockId !== detailID && !history.includes(data.unlockId)) {
                history.push(data.unlockId);
                historyUpdated = true;
                log(`Instant Unlock Manifest ID Saved: ${data.unlockId}`);
            }

            if (historyUpdated) {
                saveUnlockedIds(history);
            }

            if (detailID === 'soundEffects') turnOnSound();
            if (detailID === 'music') turnOnMusic();
        }

        if (Globals.audioCtx.state !== 'suspended' && SFX.coin) SFX.coin();
        removeItem();
        await giveUnlockedItem(item, details);
        return;
    }

    // --- COMPLEX ITEMS (Async) ---
    const location = data.location;
    log(`Picking up ${data.name}...`);

    // Simplified: Use existing data as config, fetch only if minimal ref
    let config = data;
    try {
        // A dropped gun/bomb carries its full config (with modifiers), so don't refetch the base JSON
        if (data.savedConfig) {
            config = JSON.parse(JSON.stringify(data.savedConfig));
        } else if (location && (!config.damage && !config.modifiers && !config.timer && !config.value)) {
            log("Fetching full config from location:", location);
            const res = await fetch(`${JSON_PATHS.ROOT}${location}`);
            config = await res.json();
        }

        if (type === 'gun') {
            // Drop Helper
            const oldName = gunId();
            if (oldName) {
                // CLAMP DROP POSITION (20% margin)
                const marginX = Globals.canvas.width * 0.2;
                const marginY = Globals.canvas.height * 0.2;
                let dropX = Globals.player.x;
                let dropY = Globals.player.y;

                if (dropX < marginX) dropX = marginX;
                if (dropX > Globals.canvas.width - marginX) dropX = Globals.canvas.width - marginX;
                if (dropY < marginY) dropY = marginY;
                if (dropY > Globals.canvas.height - marginY) dropY = Globals.canvas.height - marginY;

                Globals.groundItems.push({
                    x: dropX, y: dropY,
                    roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                    vx: (Math.random() - 0.5) * 5, // Random pop
                    vy: (Math.random() - 0.5) * 5,
                    friction: 0.9,
                    solid: true,
                    moveable: true,
                    size: 15,
                    floatOffset: Math.random() * 100,
                    data: {
                        name: Globals.gun.name || ("gun_" + oldName), // same label as when it was picked up
                        type: "gun",
                        location: `${JSON_PATHS.ITEMS_DIR}guns/player/${oldName}.json`,
                        rarity: "common",
                        starter: false, // Old gun is no longer starter?
                        colour: (Globals.gun.Bullet && (Globals.gun.Bullet.colour || Globals.gun.Bullet.color)) || Globals.gun.colour || Globals.gun.color || "gold",
                        savedConfig: JSON.parse(JSON.stringify(Globals.gun)) // keep modifiers on the dropped gun
                    }
                });
            }

            config = carryGunMods(Globals.gun, config);
            Globals.gun = addGunUpgrades(config);

            // REFRESH AMMO STATS
            if (Globals.gun.Bullet?.ammo?.active) {
                Globals.player.ammoMode = Globals.gun.Bullet?.ammo?.type || 'finite';
                Globals.player.maxMag = Globals.gun.Bullet?.ammo?.amount || 100;
                Globals.player.reloadTime = Globals.gun.Bullet?.ammo?.resetTimer !== undefined ? Globals.gun.Bullet?.ammo?.resetTimer : (Globals.gun.Bullet?.ammo?.reload || 1000);

                // Reset ammo to full on pickup? Yes, usually finding a gun gives you full ammo for it.
                Globals.player.ammo = Globals.player.maxMag;
                Globals.player.reloading = false;
            } else {
                // Infinite ammo fallback if config missing/inactive
                Globals.player.ammoMode = 'infinite';
                Globals.player.ammo = 999;
            }

            // The gun's id comes from its location, so make sure the config carries one
            if (!config.location && location) config.location = location;
            saveLoadout();
            log(`Equipped Gun: ${config.name} (${gunId()})`);
            spawnFloatingText(Globals.player.x, Globals.player.y - 30, config.name.toUpperCase(), config.colour || "gold");

            // PERSIST UNLOCKS ONLY (Peashooter)
            try {
                const saved = getUnlocks();
                const key = JSON_PATHS.GAME;
                if (!saved[key]) saved[key] = {};
                if (location.endsWith('peashooter.json')) {
                    saved[key].unlocked_peashooter = true;
                    saveUnlocks(saved);
                }
            } catch (e) { console.error("Failed to save unlock:", e); }
        }
        else if (type === 'bomb') {
            const oldName = bombId();
            if (oldName) {
                const marginX = Globals.canvas.width * 0.2;
                const marginY = Globals.canvas.height * 0.2;
                let dropX = Globals.player.x;
                let dropY = Globals.player.y;
                if (dropX < marginX) dropX = marginX;
                if (dropX > Globals.canvas.width - marginX) dropX = Globals.canvas.width - marginX;
                if (dropY < marginY) dropY = marginY;
                if (dropY > Globals.canvas.height - marginY) dropY = Globals.canvas.height - marginY;

                Globals.groundItems.push({
                    x: dropX, y: dropY,
                    roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                    vx: (Math.random() - 0.5) * 5,
                    vy: (Math.random() - 0.5) * 5,
                    friction: 0.9,
                    solid: true,
                    moveable: true,
                    size: 15,
                    floatOffset: Math.random() * 100,
                    data: {
                        name: Globals.bomb.name || ("bomb_" + oldName), // same label as when it was picked up
                        type: "bomb",
                        location: `${JSON_PATHS.ITEMS_DIR}bombs/${oldName}.json`,
                        rarity: "common",
                        starter: false,
                        colour: Globals.bomb.colour || Globals.bomb.color || "white",
                        savedConfig: JSON.parse(JSON.stringify(Globals.bomb)) // keep modifiers on the dropped bomb
                    }
                });
            }

            Globals.bomb = config;
            // The bomb's id comes from its location, so make sure the config carries one
            if (!config.location && location) config.location = location;
            saveLoadout();
            // Grant +3 bombs immediately upon getting a new bomb type so player has ammo to test it
            Globals.player.inventory = Globals.player.inventory || {};
            Globals.player.inventory.bombs = (Globals.player.inventory.bombs || 0) + 3;

            log(`Equipped Bomb: ${config.name} (+3 bombs given)`);
            spawnFloatingText(Globals.player.x, Globals.player.y - 30, config.name.toUpperCase(), config.colour || "white");
        }
        else if (type === 'modifier' || data.modify) {
            // GENERIC MODIFIER HANDLER
            // Check target: modify="gun" or "key" or "player"
            const target = data.modify || (type === 'modifier' ? 'gun' : 'gun'); // Default?

            if (target === 'key' || (data.modifiers && data.modifiers.keys)) {
                // Key Pickup
                const amountProp = (data.modifiers && data.modifiers.keys) ? data.modifiers.keys : "+1";
                const amount = parseInt(amountProp) || 1;

                const current = Globals.player.inventory.keys || 0;
                const max = Globals.player.inventory.maxKeys || 5;

                if (current >= max) {
                    cantPickUp(item, "KEYS FULL");
                    return; // Full
                }

                Globals.player.inventory.keys = Math.min(max, current + amount);
                spawnFloatingText(Globals.player.x, Globals.player.y - 40, `+${amount} KEY`, "#f1c40f");
                if (Globals.elements.keys) Globals.elements.keys.innerText = Globals.player.inventory.keys;
            }
            else if (target === 'gun') {
                log(`Attempting to apply gun modifier: ${JSON.stringify(data)}`);
                const applied = applyModifierToGun(Globals.gun, data);
                log(`Gun modifier applied result: ${applied}`);
                if (applied) {
                    (Globals.gun.mods ||= []).push(data.modifiers); // so the next gun gets it too
                    spawnFloatingText(Globals.player.x, Globals.player.y - 40, "+GUN MOD", "#9b59b6");
                    // PERSIST CHANGE
                    saveLoadout();
                }
            }
            else if (target === 'player' || target.startsWith('player.')) {
                // Apply to Globals.player
                if (data.modifiers) {
                    let applied = false;
                    const baseTarget = target === 'player' ? '' : target.substring(7) + '.'; // e.g. "inventory."

                    // A shield item puts a whole shield on you, also after the last one broke
                    const givesShield = target === 'player' && Object.keys(data.modifiers).some(k => k.startsWith('shield.'));
                    const sh = Globals.player.shield;
                    if (givesShield && sh?.active && sh.hp >= (sh.maxHp || 0)) {
                        cantPickUp(item, "SHIELD FULL");
                        return;
                    }

                    for (const key in data.modifiers) {
                        let val = data.modifiers[key];
                        // Map 'bombs' shorthand to 'inventory.bombs'
                        let targetKey = baseTarget + key;
                        if (targetKey === 'bombs') targetKey = 'inventory.bombs';
                        // Bomb ammo without a bomb type can't be dropped (on purpose: keeps pacifist runs bomb-free)
                        if (targetKey === 'inventory.bombs' && !bombId()) {
                            log("Player picked up bombs but has no bomb type");
                        }

                        let isRelative = false;
                        if (typeof val === 'string' && (val.startsWith('+') || val.startsWith('-'))) {
                            isRelative = true;
                        }

                        // Type Coercion
                        if (val === "true") val = true;
                        else if (val === "false") val = false;
                        else if (!isNaN(val) && typeof val !== 'boolean') val = parseFloat(val);

                        // Handle Dot Notation (e.g. shield.active or inventory.bombs)
                        if (targetKey.includes('.')) {
                            const parts = targetKey.split('.');
                            let current = Globals.player;
                            let valid = true;
                            for (let i = 0; i < parts.length - 1; i++) {
                                // Initialize intermediate object paths if they don't exist
                                if (current[parts[i]] === undefined) {
                                    current[parts[i]] = {};
                                }
                                current = current[parts[i]];
                            }
                            if (valid) {
                                const leaf = parts[parts.length - 1];

                                // SPECIAL CHECK: Max Bombs
                                if (targetKey === 'inventory.bombs') {
                                    const maxBombs = Globals.player.inventory.maxBombs || 10;
                                    const currentBombs = typeof current[leaf] === 'number' ? current[leaf] : 0;

                                    if (currentBombs >= maxBombs && (isRelative ? val > 0 : val > currentBombs)) {
                                        cantPickUp(item, "BOMBS FULL");
                                        return; // Full
                                    }
                                }

                                // SPECIAL CHECK: Max Keys
                                if (targetKey === 'inventory.keys') {
                                    const maxKeys = Globals.player.inventory.maxKeys || 5;
                                    const currentKeys = typeof current[leaf] === 'number' ? current[leaf] : 0;

                                    if (currentKeys >= maxKeys && (isRelative ? val > 0 : val > currentKeys)) {
                                        cantPickUp(item, "KEYS FULL");
                                        return; // Full
                                    }
                                }

                                // A "+100 max" on a cap the player JSON left out adds to the default cap, not to 0
                                if (isRelative && current[leaf] === undefined && parts[0] === 'inventory' && INVENTORY_DEFAULTS[leaf] !== undefined) current[leaf] = INVENTORY_DEFAULTS[leaf];
                                if (isRelative && typeof current[leaf] === 'number') {
                                    current[leaf] += val;
                                } else {
                                    current[leaf] = val;
                                }

                                // Clamp Bombs after add (just in case)
                                if (targetKey === 'inventory.bombs') {
                                    const maxBombs = Globals.player.inventory.maxBombs || 10;
                                    if (current[leaf] > maxBombs) current[leaf] = maxBombs;
                                }
                                // Clamp Keys after add
                                if (targetKey === 'inventory.keys') {
                                    const maxKeys = Globals.player.inventory.maxKeys || 5;
                                    if (current[leaf] > maxKeys) current[leaf] = maxKeys;
                                }

                                applied = true;
                                log(`Player Mod: Set ${targetKey} to ${current[leaf]}`);
                            }
                        } else {
                            // Allow adding new properties (e.g. 3dglasses)
                            // if (Globals.player[targetKey] !== undefined) {
                            if (isRelative && typeof Globals.player[targetKey] === 'number') {
                                Globals.player[targetKey] += val;
                            } else {
                                Globals.player[targetKey] = val;
                            }
                            applied = true;
                            log(`Player Mod: Set ${targetKey} to ${Globals.player[targetKey]}`);
                            // }
                        }
                    }
                    if (givesShield && Globals.player.shield) {
                        const sh = Globals.player.shield;
                        sh.maxHp = sh.maxHp || 10;
                        sh.hp = sh.maxHp;
                        sh.lastHit = 0;
                    }
                    if (applied) spawnFloatingText(Globals.player.x, Globals.player.y - 40, "+PLAYER MOD", "#3498db");
                }
            }
        }

        if (SFX && SFX.pickup) SFX.pickup();
        removeItem();

    } catch (e) {
        console.error("Failed to load/equip item:", e);
        item.pickingUp = false; // Allow retry on error?
        log("Error equipping item");
    }
}

// An unlock for a gun, bomb, modifier or supplies also hands over the first one there and then
// (after that it can turn up as a normal drop). The unlock's "json" is the item, or its "item" is.
async function giveUnlockedItem(item, details) {
    const path = details.item || (details.json?.startsWith('rewards/items/') ? details.json : null);
    if (!path) return;
    try {
        const res = await fetch(`${JSON_PATHS.ROOT}${path}`);
        if (!res.ok) throw new Error(`${path}: ${res.status}`);
        const data = await res.json();
        if (!data.location) data.location = path;
        // On the floor first, so it stays there if you have no room for it (keys full)
        const gift = { ...item, data, pickingUp: false };
        Globals.groundItems.push(gift);
        await pickupItem(gift, "You");
    } catch (e) {
        console.error("Failed to hand over the unlocked item:", e);
    }
}

// The bullet modifiers you have picked up this run come with you to the next gun. Each gun lists the ones it
// has (gun.mods, oldest first), so a gun you dropped and pick up again only gets those it missed.
// What an upgrade switch drops when you have paid for something with no item of its own (see Switches.js)
export function upgradeToken(s, upgradeId) {
    // Out of reach of where you stand to pay (you pick things up from 80 px), towards the middle of the room
    const cx = Globals.canvas.width / 2, cy = Globals.canvas.height / 2;
    const d = Math.hypot(cx - s.x, cy - s.y) || 1;
    return {
        x: s.x + (cx - s.x) / d * 120, y: s.y + (cy - s.y) / d * 120,
        data: { type: 'upgrade', name: s.name, upgradeId, colour: s.colour || s.color || '#f1c40f' },
        roomX: Globals.player.roomX, roomY: Globals.player.roomY,
        vx: 0, vy: 0, friction: 0.9, size: 15,
        floatOffset: Math.random() * 100
    };
}

export function carryGunMods(from, to) {
    const gun = JSON.parse(JSON.stringify(to)); // not the shared item template
    const had = (gun.mods ||= []).length;
    (from?.mods || []).slice(had).forEach(modifiers => {
        applyModifierToGun(gun, { modifiers });
        gun.mods.push(modifiers);
    });
    return gun;
}

export function applyModifierToGun(gunObj, modConfig) {
    // Fix: Define mods
    const mods = modConfig.modifiers;
    let appliedAny = false;
    for (const key in mods) {
        let val = mods[key];
        let isRelative = false;

        // Check for relative modifiers (String starting with + or -)
        if (typeof val === 'string') {
            if (val.startsWith('+') || val.startsWith('-')) {
                isRelative = true;
            }
        }

        // Type conversion
        if (val === "true") val = true;
        else if (val === "false") val = false;
        else if (!isNaN(val)) val = parseFloat(val);

        // Helper to apply
        const applyTo = (obj, prop, value, relative) => {
            // Handle Dot Notation (e.g. "multiDirectional.active")
            if (prop.includes('.')) {
                const parts = prop.split('.');
                let current = obj;
                // Traverse to parent
                for (let i = 0; i < parts.length - 1; i++) {
                    if (current[parts[i]] === undefined) return false; // Path doesn't exist
                    current = current[parts[i]];
                }
                const leaf = parts[parts.length - 1];

                // Now apply to leaf
                if (current[leaf] !== undefined) {
                    if (relative && typeof current[leaf] === 'number' && typeof value === 'number') {
                        let old = current[leaf];
                        current[leaf] += value;
                        if (current[leaf] < 0 && leaf !== 'startX' && leaf !== 'startY') current[leaf] = 0.05;
                    } else {
                        current[leaf] = value;
                    }
                    return true;
                }
                return false;
            }

            // Standard Flat Prop
            if (obj[prop] !== undefined) {
                if (relative && typeof obj[prop] === 'number' && typeof value === 'number') {
                    let old = obj[prop];
                    obj[prop] += value;
                    // Prevent negative stats where inappropriate (heuristic)
                    if (obj[prop] < 0 && prop !== 'startX' && prop !== 'startY') obj[prop] = 0.05; // Cap fireRate at 0.05 (20/sec)
                } else {
                    obj[prop] = value;
                }
                return true;
            }
            // ALLOW CREATION on Bullet object (for curve, homing, etc)
            if (obj === gunObj.Bullet) {
                obj[prop] = value;
                return true;
            }
            return false;
        };

        // Try Gun Root
        if (applyTo(gunObj, key, val, isRelative)) {
            appliedAny = true;
            continue;
        }

        // Try Bullet
        if (!gunObj.Bullet) gunObj.Bullet = {};
        if (applyTo(gunObj.Bullet, key, val, isRelative)) {
            appliedAny = true;
            continue;
        }

        // Catch-all fallbacks for specific keys if not handled above
        if (key === 'homing') {
            gunObj.Bullet.homing = val;
            appliedAny = true;
        }
    }
    return appliedAny;
}

// --- UNLOCK SYSTEM ---
let unlockQueue = [];

// Helper to spawn unlock item
export async function spawnUnlockItem(x, y, isBossDrop = false, rarityFilter = null) {
    try {
        // 1. Fetch Manifest
        const res = await fetch(`${JSON_PATHS.ROOT}rewards/unlocks/manifest.json`);
        if (!res.ok) return;
        const manifest = await res.json();
        const allUnlocks = manifest.unlocks || [];

        // 2. Filter Unlocked
        const unlockedIds = getUnlockedIds();
        Globals.sessionSpawnedUnlocks = Globals.sessionSpawnedUnlocks || [];

        const available = allUnlocks.filter(path => {
            // Normalize manifest path to simple ID (filename)
            const simpleId = path.split('/').pop().replace(/\.json$/i, '');
            // Check against permanent storage AND the current session's spawned items
            return !unlockedIds.includes(simpleId) && !unlockedIds.includes(path) && !Globals.sessionSpawnedUnlocks.includes(path);
        });

        log(`SpawnUnlockItem: Found ${allUnlocks.length} total, ${unlockedIds.length} unlocked. Available: ${available.length}`);

        if (available.length === 0) {
            log("All items unlocked! Spawning EXTRA Shards!");
            // Provide Red Shards if no unlocks left
            spawnCurrencyShard(x, y, 'red', 25);
            return;
        }

        // 3. Pick Random (Filter Spawnable logic + Rarity)
        // Parallelize fetching to eliminate the massive boss kill lag
        Globals.unlockDetailsCache = Globals.unlockDetailsCache || {};

        const fetchPromises = available.map(async id => {
            if (Globals.unlockDetailsCache[id]) {
                return { id, d: Globals.unlockDetailsCache[id] };
            }
            try {
                const dRes = await fetch(`${JSON_PATHS.ROOT}rewards/unlocks/${id}.json`);
                if (dRes.ok) {
                    const d = await dRes.json();
                    Globals.unlockDetailsCache[id] = d;
                    return { id, d };
                }
            } catch (e) { }
            return null;
        });

        const results = await Promise.all(fetchPromises);

        const candidates = [];
        const priorityCandidates = []; // for hasItem: false items

        for (const res of results) {
            if (!res) continue;
            const { id, d } = res;

            // Filter: Spawnable Check
            if (d.spawnable === false) continue;

            // Filter: Rarity Check (if filter provided)
            if (rarityFilter) {
                const r = d.rarity || 'common'; // Default to common
                if (!rarityFilter[r]) continue;
            }

            // User Request: Prioritize hasItem: false (Meta Unlocks)
            if (d.hasItem === false) {
                priorityCandidates.push(id);
            } else {
                candidates.push(id);
            }
        }

        // PRIORITIZE "hasItem: false" items first
        let nextUnlockId = null;

        if (priorityCandidates.length > 0) {
            log("Spawning PRIORITY Unlock (hasItem: false): Found " + priorityCandidates.length);
            nextUnlockId = priorityCandidates[Math.floor(Math.random() * priorityCandidates.length)];
        } else if (candidates.length > 0) {
            nextUnlockId = candidates[Math.floor(Math.random() * candidates.length)];
        } else {
            // Give red shards if no valid candidate left matching filters
            spawnCurrencyShard(x, y, 'red', 25);
            return;
        }

        log("Spawning Unlock Item:", nextUnlockId);

        // Flag this item as spawned to prevent concurrent identical boss drops
        Globals.sessionSpawnedUnlocks.push(nextUnlockId);

        // Details pull from cache safely now
        let unlockName = "Unlock Reward";
        let unlockDetails = Globals.unlockDetailsCache[nextUnlockId] || null;
        if (unlockDetails && unlockDetails.name) unlockName = unlockDetails.name;

        // 4. Spawn Physical Item

        //chris<---
        Globals.groundItems.push({
            x: x, y: y,
            roomX: Globals.player.roomX, roomY: Globals.player.roomY,
            vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5,
            friction: 0.9, solid: true, moveable: true, size: 20,
            floatOffset: 0,
            data: {
                name: unlockName,
                details: unlockDetails, // Store full details
                type: "unlock", // New Type
                unlockId: nextUnlockId,
                colour: "gold",
                size: 20,
                rarity: "legendary",
                isBossDrop: isBossDrop
            }
        });
        spawnFloatingText(x, y - 40, "UNLOCK REWARD!", "gold");

    } catch (e) {
        console.error("Failed to spawn unlock item:", e);
    }
}

// Every item a random drop of this rarity can be right now: unlocked, not a starter, special or unlock wrapper
export function dropPool(rarity) {
    if (!window.allItemTemplates) return [];
    // 0. Fetch Unlock State
    const unlocks = getUnlocks();
    const unlockedIds = getUnlockedIds();
    // Files opened by an unlock you own. An unlock's id doesn't always match its file's name
    // ("geometrygun" opens guns/player/geometry.json), so match on the file it points at too.
    const unlockedFiles = new Set(window.allItemTemplates
        .filter(i => i && i.isUnlockWrapper && i.location && unlockedIds.includes(i.unlockId))
        .map(i => i.location.replace(/^\/?json\//, '')));

    const isUnlocked = (item) => {
        if (!item.unlocked) return true; // Default: Unlocked
        if (item.location && unlockedFiles.has(item.location.replace(/^\/?json\//, ''))) return true;
        let isActive = item.unlocked.active; // Default state from JSON

        // Check Persistence Overrides (Keyed by location/path)
        const stored = unlocks[item.location];
        if (stored && stored.unlocked && stored.unlocked.active !== undefined) {
            isActive = stored.unlocked.active;
        }

        // Check ID-based Unlocks (game_unlocked_ids)
        // 1. Explicit unlockId in item JSON
        if (item.unlockId && unlockedIds.some(id => id === item.unlockId)) return true;

        // 2. Implicit ID Logic (Filename vs Path)
        if (item.location) {
            const cleanPath = item.location.replace(/\.json$/i, '').toLowerCase(); // Full path w/o ext
            const filenameId = cleanPath.split('/').pop(); // Just filename (e.g. "add3bombs")

            // Check against unlocked IDs
            const match = unlockedIds.some(rawId => {
                const id = rawId.toLowerCase();
                // A. Exact Filename Match (e.g. ID "add3bombs" matches "add3bombs.json")
                if (id === filenameId) return true;

                // B. Path Suffix Match (e.g. ID "inventory/add3bombs" matches ".../inventory/add3bombs.json")
                // Only if ID contains a slash to avoid generic suffix false positives
                if (id.includes('/') && cleanPath.endsWith(id)) return true;

                return false;
            });
            if (match) return true;
        }

        return isActive;
    };

    return window.allItemTemplates.filter(i =>
        i &&
        (i.rarity || 'common').toLowerCase() === rarity.toLowerCase() &&
        i.starter === false &&
        i.special !== true &&
        i.type !== 'unlock' &&
        i.isUnlockWrapper !== true &&
        (i._isUnlock === true || isUnlocked(i))
    );
}

// How many recent drops a new drop tries not to repeat
const RECENT_DROPS = 3;
const dropKey = (item) => itemId(item) || item.name;

// Pick one item from a rarity's pool. Every item is equally likely, except that it steers away
// from the gun/bomb you're holding, the last few drops and what this room is already dropping,
// as long as the pool has something else. A pool of one item still drops that item.
export function pickDrop(candidates, alsoAvoid = []) {
    if (!candidates || !candidates.length) return null;
    const held = [gunId(), bombId()].filter(Boolean);
    const recent = Globals.recentDrops || [];
    const avoid = new Set([...recent, ...alsoAvoid.map(dropKey)]);
    const tiers = [
        candidates.filter(i => !held.includes(itemId(i)) && !avoid.has(dropKey(i))),
        candidates.filter(i => !held.includes(itemId(i))),
        candidates,
    ];
    const pool = tiers.find(t => t.length > 0);
    return pool[Math.floor(Math.random() * pool.length)];
}

function rememberDrop(item) {
    Globals.recentDrops = [...(Globals.recentDrops || []), dropKey(item)].slice(-RECENT_DROPS);
}

export function spawnRoomRewards(dropConfig, label = null) {
    if (!dropConfig) return false;

    // DIRECT SPAWN LOGIC (For simple rewards like defined Shards)
    if (dropConfig.type) {
        let dropX = (Globals.canvas.width / 2) + (Math.random() - 0.5) * 40;
        let dropY = (Globals.canvas.height / 2) + (Math.random() - 0.5) * 40;

        // Spawn Manually
        Globals.groundItems.push({
            x: dropX,
            y: dropY,
            data: dropConfig,
            roomX: Globals.player.roomX, roomY: Globals.player.roomY,
            vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5,
            friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100
        });

        // Label
        if (label) {
            spawnFloatingText(dropX, dropY - 20, label, "#f1c40f");
        }
        return true;
    }

    if (!window.allItemTemplates) return false;
    // Debug MaxDrop
    if (dropConfig.maxDrop !== undefined) {
        log(`spawnRoomRewards: maxDrop=${dropConfig.maxDrop} for`, dropConfig);
    }

    let anyDropped = false;
    const pendingDrops = [];
    // 1. Collect all POTENTIAL drops based on chances
    Object.keys(dropConfig).forEach(rarity => {
        // Skip special keys like "maxDrop"
        if (rarity === "maxDrop") return;

        const conf = dropConfig[rarity];
        if (!conf) return;

        // Roll for drop
        if (Math.random() < luckyChance(rarity, conf.dropChance || 0)) { // "Lucky" upgrade
            // Find items of this rarity
            // Fix: Check for null items, ensure Unlock Status, and NEVER drop 'unlock' wrappers from chest logic
            const candidates = dropPool(rarity);

            if (candidates.length > 0) {
                const count = conf.count || 1;
                for (let i = 0; i < count; i++) {
                    const item = pickDrop(candidates, pendingDrops.map(d => d.item));
                    pendingDrops.push({ item: item, rarity: rarity }); // Store for later
                }
            }
        }
    });

    // 2. Apply maxDrop limit
    if (dropConfig.maxDrop !== undefined && pendingDrops.length > dropConfig.maxDrop) {
        // Shuffle pendingDrops to randomly select which ones pass
        for (let i = pendingDrops.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [pendingDrops[i], pendingDrops[j]] = [pendingDrops[j], pendingDrops[i]];
        }
        // Trim to maxDrop
        pendingDrops.length = dropConfig.maxDrop;
    }

    if (dropConfig.maxDrop !== undefined) {
        log(`spawnRoomRewards: Final pending count: ${pendingDrops.length}`);
    }

    // 2.5 Handle "Special" Drops (Array of Paths)
    if (dropConfig.special && Array.isArray(dropConfig.special)) {
        dropConfig.special.forEach(path => {
            (async () => {
                try {
                    // Normalize path: Ensure no double slashed, but handle simple relative paths
                    const url = path;
                    const res = await fetch(`${url}`);
                    if (res.ok) {
                        const itemData = await res.json();
                        // Inject location property for special drops so pickupItem can save it!
                        if (!itemData.location) itemData.location = url;
                        // Spawn Logic
                        let dropX = (Globals.canvas.width / 2) + (Math.random() - 0.5) * 50;
                        let dropY = (Globals.canvas.height / 2) + (Math.random() - 0.5) * 50;

                        // Avoid Portal (if active & same room)
                        // Note: Portal usually spawns at center or specific spot.
                        if (Globals.portal.active && Globals.roomData.isBoss) {
                            const dist = Math.hypot(dropX - Globals.portal.x, dropY - Globals.portal.y);
                            if (dist < 80) {
                                // Push away
                                const angle = Math.atan2(dropY - Globals.portal.y, dropX - Globals.portal.x);
                                dropX = Globals.portal.x + Math.cos(angle) * 100;
                                dropY = Globals.portal.y + Math.sin(angle) * 100;
                            }
                        }

                        Globals.groundItems.push({
                            x: dropX,
                            y: dropY,
                            data: itemData,
                            roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                            vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5,
                            friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100
                        });
                        log("Spawned Special Item:", itemData.name);
                        spawnFloatingText(Globals.canvas.width / 2, Globals.canvas.height / 2 - 60, "SPECIAL DROP!", "#e74c3c");
                    } else {
                        console.error("Failed to fetch special item:", url);
                    }
                } catch (e) { console.error("Error spawning special item:", e); }
            })();
            anyDropped = true;
        });
    }

    // 3. Spawn the final list
    pendingDrops.forEach(drop => {
        const item = drop.item;

        // CHECK DUPLICATE (Red Shard Conversion)
        // If an item with this name already exists in the room, convert to Red Shards
        const isDuplicate = Globals.groundItems.some(g =>
            g.roomX === Globals.player.roomX && g.roomY === Globals.player.roomY &&
            g.data && g.data.name === item.name
        );

        if (isDuplicate) {
            const shardReward = 5; // Small amount
            spawnFloatingText(Globals.player.x, Globals.player.y - 60, "DUPLICATE ITEM", "#e74c3c");
            // addRedShards(shardReward); // OLD
            // Spawn at the location the item WOULD have dropped
            // We don't have exact drop coords yet in the loop for the pending drops, 
            // but we calcuated them inside the loop? 
            // Wait, the loop calculates dropX/dropY AFTER this check?
            // No, the check is inside the loop? 
            // Ah, I added the check at the start of the loop item block.
            // I need to decide where to spawn it.
            // I'll spawn it near the player for now, or calculate a safe spot.
            // Let's spawn near player to be safe.
            spawnCurrencyShard(Globals.player.x, Globals.player.y - 20, 'red', shardReward);
            return; // Skip spawn
        }

        log(`Room Clear Reward: Dropping ${drop.rarity} item: ${item.name}`);
        rememberDrop(item);

        // Drop Logic (Clamp to Safe Zone & Prevent Overlap)
        const marginX = Globals.canvas.width * 0.2;
        const marginY = Globals.canvas.height * 0.2;
        const safeW = Globals.canvas.width - (marginX * 2);
        const safeH = Globals.canvas.height - (marginY * 2);

        let dropX, dropY;
        let valid = false;
        const minDist = 40; // Avoid overlapping items

        for (let attempt = 0; attempt < 10; attempt++) {
            dropX = marginX + Math.random() * safeW;
            dropY = marginY + Math.random() * safeH;

            // Check collision with existing items in this room
            const overlap = Globals.groundItems.some(i => {
                if (i.roomX !== Globals.player.roomX || i.roomY !== Globals.player.roomY) return false;
                return Math.hypot(i.x - dropX, i.y - dropY) < minDist;
            });

            // Check collision with Portal (if active)
            let portalOverlap = false;
            if (Globals.portal.active && Globals.roomData.isBoss) {
                const pDist = Math.hypot(dropX - Globals.portal.x, dropY - Globals.portal.y);
                if (pDist < 80) portalOverlap = true;
            }

            if (!overlap && !portalOverlap) {
                valid = true;
                break;
            }
        }

        Globals.groundItems.push({
            x: dropX, y: dropY,
            data: { ...item, rarity: drop.rarity }, // Inject rarity from bucket/logic
            roomX: Globals.player.roomX, roomY: Globals.player.roomY,
            vx: (Math.random() - 0.5) * 5,
            vy: (Math.random() - 0.5) * 5,
            friction: 0.9,
            solid: true, moveable: true, size: 15,
            floatOffset: Math.random() * 100
        });

        anyDropped = true;

        // If a label was passed (e.g. "KEY BONUS"), show it!
        if (label) {
            spawnFloatingText(dropX, dropY - 20, label, "#FFD700"); // Gold text
        }
    });

    return anyDropped;
}

// A chance at red shards, by the player (game.json rewards.shards.red[key]: beatTwist, beatSpecial, bonus)
export function maybeRedShards(key) {
    const amount = calculateShardDrop('red', key, null);
    if (amount > 0) spawnCurrencyShard(Globals.player.x, Globals.player.y - 20, 'red', amount);
    return amount;
}

// --- RESTORED SHARD LOGIC ---
export function spawnCurrencyShard(x, y, type, amount) {
    // Check config
    if (!Globals.gameData.redShards && type === 'red') return;
    if (!Globals.gameData.greenShards && type === 'green') return;
    amount = boostShards(type, amount); // "More Red/Green Shards" upgrades

    const angle = Math.random() * Math.PI * 2;
    const offset = 30 + Math.random() * 20;
    const spawnX = x + Math.cos(angle) * offset;
    const spawnY = y + Math.sin(angle) * offset;
    let shardMessage = 'shard'
    if (amount > 1)
        shardMessage = 'shards'

    Globals.groundItems.push({
        x: spawnX, y: spawnY,
        roomX: Globals.player.roomX, roomY: Globals.player.roomY,
        vx: (Math.random() - 0.5) * 10,
        vy: (Math.random() - 0.5) * 10,
        friction: 0.92,
        solid: true,
        moveable: true,
        size: 10,
        floatOffset: Math.random() * 100,
        pickupCooldown: 30, // 0.5s cooldown

        data: {
            type: 'shard',
            shardType: type, // 'red' or 'green'
            amount: amount,
            name: type === 'red' ? `${amount} Red ${shardMessage}` : `${amount} Green ${shardMessage}`,
            rarity: 'common',
            colour: type === 'red' ? "#e74c3c" : "#2ecc71"
        }
    });
}

// export function updateItems() {
export function updateItems() {
    if (!Globals.groundItems) return;

    const PICKUP_THRESHOLD = 80; // Extended range for easier pickup
    const HEAT_MAX = 100;

    for (let i = Globals.groundItems.length - 1; i >= 0; i--) {
        const item = Globals.groundItems[i];
        if (item.vanishing) continue; // an item room's other choice, on its way out: no pushing, no picking up

        // 1. Physics (Float/Slide)
        if (item.vx === undefined) { item.vx = 0; item.vy = 0; }

        item.x += item.vx;
        item.y += item.vy;

        item.vx *= (item.friction || 0.9);
        item.vy *= (item.friction || 0.9);

        // Wall Bounds
        const margin = item.size || 15;
        if (item.x < margin) { item.x = margin; item.vx *= -0.5; }
        if (item.x > Globals.canvas.width - margin) { item.x = Globals.canvas.width - margin; item.vx *= -0.5; }
        if (item.y < margin) { item.y = margin; item.vy *= -0.5; }
        if (item.y > Globals.canvas.height - margin) { item.y = Globals.canvas.height - margin; item.vy *= -0.5; }

        // Player Collision (Push/Slide away)
        const minDist = (Globals.player.size || 20) + (item.size || 15); // Collision radius
        const collisionDist = Math.hypot(Globals.player.x - item.x, Globals.player.y - item.y);

        if (collisionDist < minDist) {
            const angle = Math.atan2(item.y - Globals.player.y, item.x - Globals.player.x);

            // Push item away
            const overlap = minDist - collisionDist;
            // Split overlap to prevent snapping (soft push)
            item.x += Math.cos(angle) * overlap;
            item.y += Math.sin(angle) * overlap;

            // Add velocity for "kick" feel
            const pushForce = 0.5;
            item.vx += Math.cos(angle) * pushForce;
            item.vy += Math.sin(angle) * pushForce;
        }

        // 3.5 Item-Item Collision (Bounce off each other)
        for (let j = i - 1; j >= 0; j--) {
            const other = Globals.groundItems[j];
            const dx = item.x - other.x;
            const dy = item.y - other.y;
            const dist = Math.hypot(dx, dy);
            const minD = (item.size || 15) + (other.size || 15);

            if (dist < minD) {
                const angle = Math.atan2(dy, dx);
                const overlap = minD - dist;

                // Push apart (half each)
                const pushX = Math.cos(angle) * overlap * 0.5;
                const pushY = Math.sin(angle) * overlap * 0.5;

                item.x += pushX;
                item.y += pushY;
                other.x -= pushX;
                other.y -= pushY;

                // Bounce (add velocity away from center)
                const kick = 0.2; // Small bounce
                const kvx = Math.cos(angle) * kick;
                const kvy = Math.sin(angle) * kick;

                item.vx += kvx;
                item.vy += kvy;
                other.vx -= kvx;
                other.vy -= kvy;
            }
        }

        // 3.6 Chest Collision (Push items away from solid chests)
        Globals.chests.forEach(chest => {
            if (chest.solid || chest.state !== 'hidden') { // Avoid all visible chests? User said "chest is solid!"
                // Use AABB vs Circle
                const padding = 5;
                const cX = chest.x - padding;
                const cY = chest.y - padding;
                const cW = chest.width + padding * 2;
                const cH = chest.height + padding * 2;

                const iR = item.size || 15;

                // Find closest point on AABB to Circle Center
                const closestX = Math.max(cX, Math.min(item.x, cX + cW));
                const closestY = Math.max(cY, Math.min(item.y, cY + cH));

                const dx = item.x - closestX;
                const dy = item.y - closestY;
                const distSq = dx * dx + dy * dy;

                if (distSq < iR * iR) {
                    // Collision!
                    const dist = Math.sqrt(distSq);
                    const overlap = iR - dist;

                    // Normal
                    let nx = dx / dist;
                    let ny = dy / dist;

                    // Edge case: item inside chest center? dist=0
                    if (dist === 0) {
                        nx = 1; ny = 0; // Push right
                    }

                    item.x += nx * overlap;
                    item.y += ny * overlap;

                    // Bounce
                    item.vx += nx * 2;
                    item.vy += ny * 2;
                }
            }
        });

        // Decrement Cooldown
        if (item.pickupCooldown > 0) item.pickupCooldown--;

        // Lazy Init Heat
        if (item.collisionHeat === undefined) item.collisionHeat = 0;

        const dist = Math.hypot(Globals.player.x - item.x, Globals.player.y - item.y);

        // "Magnet" upgrade: shards fly to you from further away
        const magnet = magnetRange();
        if (magnet && item.data?.type === 'shard' && dist >= PICKUP_THRESHOLD && dist < PICKUP_THRESHOLD + magnet) {
            const pull = 1.2;
            item.vx += (Globals.player.x - item.x) / dist * pull;
            item.vy += (Globals.player.y - item.y) / dist * pull;
        }

        if (dist < PICKUP_THRESHOLD) {
            // Player is touching/close
            // Player is touching/close
            // if (!item.pickupCooldown || item.pickupCooldown <= 0) {
            //     // Increase Heat (Sustained contact or rapid bumps) -- DISABLED BY USER REQUEST
            //     item.collisionHeat += 5;
            //     if (item.collisionHeat > HEAT_MAX) item.collisionHeat = HEAT_MAX;
            // }

            // ALLOW MANUAL OVERRIDE (Space) OR HEAT TRIGGER
            // EXCEPTION: Shards are auto-pickup
            if (item.data && item.data.type === 'shard') {
                if (item.pickupCooldown && item.pickupCooldown > 0) continue;
                pickupItem(item, i);
                continue;
            }
            // EXCEPTION: Health/Ammo are auto-pickup (simple items)
            if (item.data && (item.data.type === 'health' || item.data.type === 'heart' || item.data.type === 'ammo' || item.data.type === 'upgrade')) {
                if (item.pickupCooldown && item.pickupCooldown > 0) continue;
                pickupItem(item, i);
                continue;
            }

            // WEAPONS REQUIRE SPACE ONLY (No Heat/Bump)
            // Use Globals.keys safely
            if ((Globals.keys && Globals.keys['Space'])) {
                // Only consume input if pickup succeeded
                if (pickupItem(item, i)) {
                    if (Globals.keys) Globals.keys['Space'] = false; // Consume input
                }
            }
        } else {
            // Decay Heat when away
            item.collisionHeat -= 2;
            if (item.collisionHeat < 0) item.collisionHeat = 0;
        }
    }
}

export function drawItems() {
    if (!Globals.groundItems) return;
    Globals.groundItems.forEach(item => {
        const x = item.x;
        const y = item.y;
        const size = 15;

        Globals.ctx.save();
        Globals.ctx.translate(x, y);
        // Shake briefly when it couldn't be picked up
        if (item.cantPickupAt && Date.now() - item.cantPickupAt < CANT_PICKUP_SHAKE_MS) {
            Globals.ctx.translate(Math.sin(Date.now() / 25) * 4, 0);
        }

        // Hover effect
        const bob = Math.sin(Date.now() / 300) * 3;
        Globals.ctx.translate(0, bob);

        // An item room's other choice going away: it rises, spins, shrinks and fades (RoomFeatures.js)
        if (item.vanishing) {
            const p = Math.min(1, (Date.now() - item.vanishing) / 900), ease = p * p;
            Globals.ctx.globalAlpha = 1 - ease;
            Globals.ctx.translate(0, -50 * p);
            Globals.ctx.rotate(p * Math.PI * 4);
            Globals.ctx.scale(1 - 0.9 * ease, 1 - 0.9 * ease);
        }

        // Check Matrix Theme (from room config or name)
        const isMatrix = (Globals.roomData && (Globals.roomData.name === "Guns Lots of Guns" || (Globals.roomData.item && Globals.roomData.item.matrix))) || (item.data && item.data.rarity === 'matrix');

        if (isMatrix) {
            // Matrix Digital Rain Effect (Mini) around item
            Globals.ctx.fillStyle = `rgba(0, 255, 0, ${Math.random() * 0.5 + 0.2})`;
            Globals.ctx.font = '10px monospace';
            // Draw random 0s and 1s floating
            if (Math.random() > 0.8) {
                Globals.ctx.fillText(Math.random() > 0.5 ? "1" : "0", (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
            }
        }

        const itemType = item.type || (item.data && item.data.type);

        // Draw Item Base
        const itemColor = itemType === 'gun' || itemType === 'health' || itemType === 'heart' ? '#e74c3c'
            : itemType === 'bomb' ? (item.data?.colour || item.data?.color || '#f1c40f')
                : itemType === 'ammo' ? '#2ecc71' : itemType === 'unlock' ? '#f1c40f'
                    : getItemTypeColor(itemType, item.data) || item.color || '#95a5a6';
        drawSides(Globals.ctx, c => {
            if (itemType === 'bomb') c.arc(0, 0, size / 2, 0, Math.PI * 2);
            else if (itemType === 'health' || itemType === 'heart') {
                c.moveTo(0, size / 3);
                c.arc(-size / 4, -size / 6, size / 4, Math.PI, 0);
                c.arc(size / 4, -size / 6, size / 4, Math.PI, 0);
                c.lineTo(0, size / 2);
            } else if (itemType === 'ammo') c.rect(-size / 3, -size / 2, size / 1.5, size);
            else c.rect(-size / 2, -size / 2, size, size);
        }, itemColor, 10);
        if (itemType === 'gun') {
            Globals.ctx.fillStyle = '#e74c3c'; // Redish
            Globals.ctx.fillRect(-size / 2, -size / 2, size, size);
            Globals.ctx.fillStyle = 'white';
            Globals.ctx.font = '10px monospace';
            Globals.ctx.textAlign = 'center';
            Globals.ctx.fillText("G", 0, 4);
        } else if (itemType === 'bomb') {
            const bombColor = (item.data && (item.data.colour || item.data.color)) ? (item.data.colour || item.data.color) : '#f1c40f';
            Globals.ctx.fillStyle = bombColor;
            Globals.ctx.beginPath();
            Globals.ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
            Globals.ctx.fill();
        } else if (itemType === 'health' || itemType === 'heart') {
            Globals.ctx.fillStyle = '#e74c3c';
            Globals.ctx.beginPath();
            Globals.ctx.moveTo(0, size / 3);
            Globals.ctx.arc(-size / 4, -size / 6, size / 4, Math.PI, 0);
            Globals.ctx.arc(size / 4, -size / 6, size / 4, Math.PI, 0);
            Globals.ctx.lineTo(0, size / 2);
            Globals.ctx.fill();
        } else if (itemType === 'ammo') {
            Globals.ctx.fillStyle = '#2ecc71'; // Green
            Globals.ctx.fillRect(-size / 3, -size / 2, size / 1.5, size);
        } else if (itemType === 'unlock') {
            // UNLOCK REWARD (Gold Square)
            Globals.ctx.fillStyle = '#f1c40f'; // Gold
            Globals.ctx.fillRect(-size / 2, -size / 2, size, size);
            Globals.ctx.strokeStyle = '#fff';
            Globals.ctx.lineWidth = 2;
            Globals.ctx.strokeRect(-size / 2, -size / 2, size, size);
            Globals.ctx.fillStyle = 'black';
            Globals.ctx.font = '10px monospace'; // or it takes the size of whatever text was drawn last
            Globals.ctx.textAlign = 'center';
            Globals.ctx.fillText("U", 0, 4);
        } else {
            // Generic Item - Use Type Color
            Globals.ctx.fillStyle = getItemTypeColor(itemType, item.data) || item.color || '#95a5a6';
            Globals.ctx.fillRect(-size / 2, -size / 2, size, size);
        }

        // Rarity Effects (Glow/Pulse)
        let rarity = (item.data && item.data.rarity) ? item.data.rarity.toLowerCase() : 'common';

        // Auto-Upgrade Unlocks to Legendary (for visual effects)
        if (item.data && (item.data.name === 'Minimap' || item.data.unlock || item.data.unlockId || item.data.type === 'unlock')) {
            if (rarity === 'common' || rarity === 'special') rarity = 'legendary';
        }

        if (rarity !== 'common') {
            const time = Date.now() / 1000;
            let glowColor = 'rgba(255, 255, 255, 0.5)';
            let pulse = 0;
            let hasBeam = false;

            if (rarity === 'rare') {
                glowColor = 'rgba(52, 152, 219, 0.6)'; // Blue
                pulse = Math.sin(time * 2) * 5;
            } else if (rarity === 'epic') {
                glowColor = 'rgba(155, 89, 182, 0.8)'; // Purple
                pulse = Math.sin(time * 4) * 8;
            } else if (rarity === 'legendary') {
                glowColor = 'rgba(241, 196, 15, 0.9)'; // Gold
                pulse = Math.sin(time * 6) * 10;
                hasBeam = true; // Gravitas!

                // Sparkles for Legendary
                if (Math.random() < 0.2) { // More sparkles
                    Globals.particles.push({
                        x: item.x + (Math.random() - 0.5) * 30,
                        y: item.y + (Math.random() - 0.5) * 30,
                        // Float up
                        vx: (Math.random() - 0.5) * 0.5,
                        vy: -Math.random() * 2.0 - 1.0,
                        life: 1.5,
                        color: Math.random() < 0.5 ? '#f1c40f' : '#ffffff',
                        size: Math.random() * 4
                    });
                }
            }

            // GRAVITAS BEAM (Legendary)
            if (hasBeam) {
                const beamHeight = 100 + Math.sin(time * 3) * 20;
                // Beam Core
                const grad = Globals.ctx.createLinearGradient(0, 0, 0, -beamHeight);
                grad.addColorStop(0, "rgba(241, 196, 15, 0.4)");
                grad.addColorStop(1, "rgba(241, 196, 15, 0)");
                Globals.ctx.fillStyle = grad;
                Globals.ctx.fillRect(-size / 2, -beamHeight, size, beamHeight);
                // Beam Outer
                const grad2 = Globals.ctx.createLinearGradient(0, 0, 0, -beamHeight * 1.5);
                grad2.addColorStop(0, "rgba(241, 196, 15, 0.1)");
                grad2.addColorStop(1, "rgba(241, 196, 15, 0)");
                Globals.ctx.fillStyle = grad2;
                Globals.ctx.fillRect(-size, -beamHeight * 1.5, size * 2, beamHeight * 1.5);
            }

            Globals.ctx.shadowBlur = 10 + pulse;
            Globals.ctx.shadowColor = glowColor;
            // Redraw border/shape with shadow
            Globals.ctx.strokeStyle = glowColor;
            Globals.ctx.lineWidth = 2;
            Globals.ctx.strokeRect(-size / 2 - 2, -size / 2 - 2, size + 4, size + 4);
            Globals.ctx.shadowBlur = 0; // Reset
        }

        // Label
        const nameData = item.data?.name || item.name;
        if (nameData) {
            let DisplayName = nameData;
            // Clean up prefixes if they exist
            if (DisplayName.startsWith("gun_")) DisplayName = DisplayName.replace("gun_", "");
            if (DisplayName.startsWith("bomb_")) DisplayName = DisplayName.replace("bomb_", "");



            Globals.ctx.fillStyle = 'white';
            Globals.ctx.font = '10px monospace';
            Globals.ctx.textAlign = 'center';
            Globals.ctx.fillText(DisplayName.toUpperCase(), 0, -size);
        }

        // Interact Prompt (Space)
        const dist = Math.hypot(Globals.player.x - item.x, Globals.player.y - item.y);
        if (dist < 80 && (!item.data || (item.data.type !== 'shard' && item.data.type !== 'visual_shard'))) {
            Globals.ctx.fillStyle = "#f1c40f"; // Gold
            Globals.ctx.font = "bold 12px monospace";
            Globals.ctx.fillText(keyText("SPACE"), 0, 30);
        }

        Globals.ctx.restore();
    });
}

export function calculateShardDrop(type, sourceKey, entity) {
    const rewards = Globals.gameData.rewards;
    if (!rewards || !rewards.shards) return 0; // Default fallback

    const config = rewards.shards[type];
    if (!config) return 1;

    let dropConfig = null;
    let bonus = 0;

    // sourceKey matches the JSON key (killEnemy, killBoss, enterPortal)
    if (config[sourceKey]) {
        dropConfig = config[sourceKey];

        if (sourceKey === 'killEnemy' && entity) {
            // Logic: Bonus based on HP (Hardness)
            const hp = entity.maxHp || 1;
            bonus = Math.floor(hp / 2);
        } else if (sourceKey === 'killBoss' || sourceKey === 'beatSpecial') {
            // Logic: Bonus based on Game Hardness
            const hardness = Globals.gameData.hardness || 1;
            bonus = hardness * 2;
        }
        // enterPortal has no bonus logic yet (just min/max)
    }

    if (!dropConfig) return 0;

    const min = dropConfig.minCount || 1;
    const max = dropConfig.maxCount || 1;

    // A drop can be a chance ("chance": 0.5 is half the time)
    if (typeof dropConfig.chance === 'number' && Math.random() >= dropConfig.chance) return 0;

    // Random between min and max, plus bonus
    const base = Math.floor(min + Math.random() * (max - min + 1));
    // Green shards from enemies only drop now and then (about 30% of kills). Red ones (a boss, a portal)
    // always come: they used to go through the same 30% roll, so most bosses dropped none.
    if (type !== 'green') return base + bonus;
    const awardIt = Math.floor(Math.random() * (Globals.randomGreenMaxCount - Globals.randomGreenMinCount) + Globals.randomGreenMinCount);
    return awardIt < Globals.randomGreenPerAward ? base + bonus : 0;
}

// Helper for Item Colors based on Type
function getItemTypeColor(type, data) {
    if (type === 'gun') return '#e74c3c'; // Red
    if (type === 'bomb') return '#f1c40f'; // Yellow
    if (type === 'shard') {
        if (data && data.shardType === 'red') return '#e74c3c'; // Red Shard
        return '#2ecc71'; // Green Shard (Default)
    }
    if (type === 'health' || type === 'heart') return '#e74c3c';
    if (type === 'ammo') return '#2ecc71';
    if (type === 'upgrade') return data?.colour || '#f1c40f';

    if (type === 'unlock' || (data && (data.unlock || data.unlockId))) return '#f1c40f'; // Gold for Unlocks (Legendary)

    if (type === 'modifier') {
        const loc = (data && data.location) ? data.location.toLowerCase() : "";
        if (loc.includes('player')) return '#3498db'; // Blue (Player Mod)
        if (loc.includes('bullets')) return '#9b59b6'; // Purple (Bullet Mod)
        return '#2ecc71'; // Green (Inventory/Other)
    }
    return null; // Fallback
}
