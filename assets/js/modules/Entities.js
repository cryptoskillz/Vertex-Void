import { boxSides, drawSides, drawTopEdge } from './Glasses.js';
import { fireFacing } from './Weapons.js';
import { Globals } from './Globals.js';
import { emit, EVENTS } from './Events.js';
import { log, spawnFloatingText, triggerSpeech } from './Utils.js';
import { SFX } from './Audio.js';
import { drawBigger } from './Viewport.js';
import { STATES, BOUNDARY, DOOR_SIZE, DOOR_REACH } from './Constants.js';
import { SHIELD_COLOUR } from './HUD.js';
import { saveLoadout, forgetRun, Save, KEYS } from './Persistence.js';
import { updateUI, showCredits, saveGameStats } from './UI.js';
import { pickupItem, calculateShardDrop } from './Pickups.js';
import { boostShards } from './Perks.js';
import { isBlocked as obstacleBlocks, obstacleAt } from './Obstacles.js';
import { pushBlock, onControls } from './Puzzles.js';
import { inTrophyRoom } from './Trophies.js';
import { aimVector, moveVector } from './RoomModifiers.js';


// Entities.js used to hold everything below as well. Those parts now live in their own
// modules; they are re-exported here so existing `from './Entities.js'` imports keep working.
export * from './Enemies.js';
export * from './Bombs.js';
export * from './Weapons.js';
export * from './Pickups.js';

// --- Player, doors, portal and level completion ---

// Standing at one of the room's doors?
function nearADoor(doors) {
    const p = Globals.player, w = Globals.canvas.width, h = Globals.canvas.height, reach = BOUNDARY + (Globals.roomShrinkSize || 0) + doorReach();
    const along = (pos, mid) => Math.abs(pos - mid) < DOOR_REACH;
    return (doors.top?.active && p.y <= reach && along(p.x, doors.top.x ?? w / 2))
        || (doors.bottom?.active && p.y >= h - reach && along(p.x, doors.bottom.x ?? w / 2))
        || (doors.left?.active && p.x <= reach && along(p.y, doors.left.y ?? h / 2))
        || (doors.right?.active && p.x >= w - reach && along(p.y, doors.right.y ?? h / 2));
}

// How close your middle has to be to the wall to use a door: your own size and a bit (25 at the normal size 20).
// A fixed 25 left a bigger you (a large room) stopped by the wall before it was close enough to unlock it.
const doorReach = () => Math.max(20, Globals.player.size || 20) + 5;

export function updateUse() {
    if (!Globals.keys["Space"]) return;

    // consume input so it fires once
    Globals.keys["Space"] = false;

    if (Globals.gameState !== STATES.PLAY) return;

    // Start the Tron music if it hasn't started yet
    // (Handled by startAudio listener now)

    // Piggy Bank Interaction (Home Room)
    if (Globals.roomData.type === 'home' || Globals.roomData._type === 'home') {
        const pbDist = Math.hypot(Globals.player.x - 100, Globals.player.y - 320);
        if (pbDist < 60) {
            // Open Bank UI
            if (Globals.elements.bankModal) {
                let bankedShards = Save.int(KEYS.PIGGY_BANK);
                if (Globals.elements.bankInvVal) Globals.elements.bankInvVal.innerText = Globals.player.inventory.greenShards || 0;
                if (Globals.elements.bankVaultVal) Globals.elements.bankVaultVal.innerText = bankedShards;
                const bankRed = document.getElementById('bankRedVal');
                if (bankRed) bankRed.innerText = Globals.player.inventory.redShards || 0;

                Globals.elements.bankModal.style.display = 'flex';
                Globals.gameState = STATES.BANK; // Prevent other inputs
                if (window.SFX && SFX.pickup) SFX.pickup(); // generic UI open sound
            }
            return; // Interaction complete
        }

        // Bed is x:50-130, y:50-190. Expand box by ~30px for interaction
        const nearBed = Globals.player.x > 20 && Globals.player.x < 160 && Globals.player.y > 20 && Globals.player.y < 220;
        if (nearBed) {
            if (Globals.usedBed) {
                spawnFloatingText(Globals.player.x, Globals.player.y - 50, "Already rested today!", "white", 2);
            } else if (Globals.player.hp < Globals.player.maxHp) {
                Globals.player.hp = Globals.player.maxHp;

                const keysLost = Math.min(Globals.player.inventory.keys, Math.floor(Math.random() * 3) + 1);
                Globals.player.inventory.keys -= keysLost;

                const bombsLost = Math.min(Globals.player.inventory.bombs, Math.floor(Math.random() * 3) + 1);
                Globals.player.inventory.bombs -= bombsLost;

                Globals.usedBed = true;

                if (window.SFX && SFX.powerup) SFX.powerup();
                spawnFloatingText(Globals.player.x, Globals.player.y - 50, `Rested! Lost ${keysLost} Keys & ${bombsLost} Bombs`, "lightgreen", 5);
                Globals.sleepTimer = Date.now();
                Globals.roomFreezeUntil = Date.now() + 2000;
                Globals.player.invulnUntil = Date.now() + 2000;
            } else {
                spawnFloatingText(Globals.player.x, Globals.player.y - 50, "Already well rested!", "white", 2);
            }
            return;
        }
    }

    const roomLocked = Globals.isRoomLocked();
    const doors = Globals.roomData.doors || {};

    // Feedback for Room Lock: only when you are at a door (Space / A anywhere else fires the way you face)
    if (roomLocked) {
        if (!nearADoor(doors)) return fireFacing();
        log("Cannot use doors - Room is Locked (Enemies active)");
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "Room Locked!", "red");
        return;
    }

    // Helper: are we close enough to a door?
    // FIX: Increased tolerance from +5 to +25 because collision logic stops player movement
    // slightly outside the boundary (based on speed/step size).
    const TOLERANCE = doorReach();
    // Walls move in when the room shrinks (ghost), so the use range must move with them
    const SHRINK = Globals.roomShrinkSize || 0;

    const inRangeTop = (door) => {
        const doorX = door.x !== undefined ? door.x : Globals.canvas.width / 2;
        return Globals.player.y <= BOUNDARY + SHRINK + TOLERANCE && Globals.player.x > doorX - DOOR_REACH && Globals.player.x < doorX + DOOR_REACH;
    };
    const inRangeBottom = (door) => {
        const doorX = door.x !== undefined ? door.x : Globals.canvas.width / 2;
        return Globals.player.y >= Globals.canvas.height - BOUNDARY - SHRINK - TOLERANCE && Globals.player.x > doorX - DOOR_REACH && Globals.player.x < doorX + DOOR_REACH;
    };
    const inRangeLeft = (door) => {
        const doorY = door.y !== undefined ? door.y : Globals.canvas.height / 2;
        return Globals.player.x <= BOUNDARY + SHRINK + TOLERANCE && Globals.player.y > doorY - DOOR_REACH && Globals.player.y < doorY + DOOR_REACH;
    };
    const inRangeRight = (door) => {
        const doorY = door.y !== undefined ? door.y : Globals.canvas.height / 2;
        return Globals.player.x >= Globals.canvas.width - BOUNDARY - SHRINK - TOLERANCE && Globals.player.y > doorY - DOOR_REACH && Globals.player.y < doorY + DOOR_REACH;
    };

    // Prefer the door the player is "facing" (lastMoveX/lastMoveY), fall back to any nearby door.
    const candidates = [];
    if (doors.top?.active) candidates.push({ dir: "top", door: doors.top, inRange: inRangeTop });
    if (doors.bottom?.active) candidates.push({ dir: "bottom", door: doors.bottom, inRange: inRangeBottom });
    if (doors.left?.active) candidates.push({ dir: "left", door: doors.left, inRange: inRangeLeft });
    if (doors.right?.active) candidates.push({ dir: "right", door: doors.right, inRange: inRangeRight });

    // DEBUG: Log candidates and player position
    console.log(`updateUse: Space Pressed. Player: (${Globals.player.x.toFixed(1)}, ${Globals.player.y.toFixed(1)}) BOUNDARY: ${BOUNDARY} TOLERANCE: ${TOLERANCE}`);
    candidates.forEach(c => {
        const doorX = c.door.x !== undefined ? c.door.x : Globals.canvas.width / 2;
        const doorY = c.door.y !== undefined ? c.door.y : Globals.canvas.height / 2;
        const inRange = c.inRange(c.door);
        console.log(`  Checking ${c.dir}: Active=${c.door.active}, Locked=${c.door.locked}, InRange=${inRange} (Door Post: ${doorX}, ${doorY}) (DistX: ${(Globals.player.x - doorX).toFixed(1)})`);
    })

    const facingDir =
        Globals.player.lastMoveY === -1 ? "top" :
            Globals.player.lastMoveY === 1 ? "bottom" :
                Globals.player.lastMoveX === -1 ? "left" :
                    Globals.player.lastMoveX === 1 ? "right" : null;

    let target = null;

    // DEBUG: Log Facing
    console.log(`  Facing: ${facingDir} (LastMove: ${Globals.player.lastMoveX}, ${Globals.player.lastMoveY})`);

    // 1) facing door if in range
    if (facingDir) {
        const c = candidates.find(x => x.dir === facingDir);
        if (c && c.inRange(c.door)) target = c;
    }

    // 2) otherwise first door in range
    if (!target) {
        target = candidates.find(c => c.inRange(c.door)) || null;
    }

    if (!target) { // nothing to use here: Space / A fires the way you're facing (Chris, 20 Dec)
        return fireFacing();
    }

    console.log(`  Target Acquired: ${target.dir} (Locked: ${target.door.locked})`);

    const d = target.door;

    // unlock if locked and player has keys
    if (d.locked && d.locked == 1) {
        const keyCount = Globals.player.inventory?.keys || 0;
        console.log(`  Attempting Type 1 Unlock. Keys: ${keyCount}`);

        if (keyCount > 0) {
            Globals.player.inventory.keys--;
            if (Globals.elements.keys) Globals.elements.keys.innerText = Globals.player.inventory.keys;
            d.locked = 0;
            d.unlockedByKey = true;
            log(`${target.dir} door unlocked via USE (Space)`);
            SFX.doorUnlocked();
        } else {
            log("Door is locked - no keys");
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, "Locked (Need Key)", "red");
            SFX.doorLocked();
        }
        return;
    }

    // unlock if locked and player has keys
    if (d.locked && d.locked == 2) {
        if (Globals.player.inventory?.houseKey === true) {
            d.locked = 0;
            d.unlockedByKey = true;
            log(`${target.dir} house door unlocked via USE (Space)`);
            SFX.doorUnlocked();
        } else {
            log("Door is locked - no keys");
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, "No House Key!", "red");
            SFX.doorLocked();
        }
        return;
    }

    if (d.locked && d.locked == 3) {
        if (Globals.player.inventory?.matrixKey === true) {
            d.locked = 0;
            d.unlockedByKey = true;
            log(`${target.dir} matrix door unlocked via USE (Space)`);
            SFX.doorUnlocked();
        } else {
            log("Door is locked - no keys");
            spawnFloatingText(Globals.player.x, Globals.player.y - 40, "No Matrix Key!", "red");
            SFX.doorLocked();
        }
        return;
    }

    // (optional) if you ever add "open but interact" doors, handle here
    // log(`${target.dir} door used (already unlocked)`);
}

export function updateRestart() {
    // --- 1. RESTART (Key 0) ---
    // User requested 'r' to restart (keep items if in debug mode)
    if (Globals.keys['Digit0']) {
        // Debounce? initGame handles debounce via isInitializing
        // check debug mode
        // Is DEBUG_WINDOW_ENABLED global or in Globals?
        // logic.js used window.DEBUG_WINDOW_ENABLED. 
        // We can check Globals.gameData.debug?.windowEnabled or use the DOM check
        const isDebug = (window.DEBUG_WINDOW_ENABLED === true) || (Globals.elements.debugPanel && Globals.elements.debugPanel.style.display === 'flex');

        // User requested 'r' -> Restart Run.
        // We want to reset HP/Keys/Bombs (initGame(false))
        // BUT if Debug is ON, we want to Keep Weapon (handled in Game.js via resetWeaponState check)

        //check if the ghost is in the room and we are not in debug mode
        //note the debug flag isnt working but i dont mind that the GHOST is more powerful than the CODE!!!
        if (Globals.ghostSpawned && !window.DEBUG_WINDOW_ENABLED) {
            // Find the ghost entity
            const ghost = Globals.enemies.find(e => e.type === 'ghost');
            if (ghost) {
                //pick the ghost lore from ghost restart
                if (Globals.keys['Digit9']) {
                    const ghostLore = Globals.speechData.types?.ghost_restart || ["You cannot escape me!!"];
                    const ghostLine = ghostLore[Math.floor(Math.random() * ghostLore.length)];
                    triggerSpeech(ghost, "ghost_restart", ghostLine, true);
                }
                if (Globals.keys['Digit0']) {
                    const ghostLore = Globals.speechData.types?.ghost_newgame || ["Now New world for you!"];
                    const ghostLine = ghostLore[Math.floor(Math.random() * ghostLore.length)];
                    triggerSpeech(ghost, "ghost_newgame", ghostLine, true);
                }
            }
        }
        else {
            if (Globals.restartGame) Globals.restartGame(false);
            const shakePower = 5;
            Globals.screenShake.power = Math.max(Globals.screenShake.power, shakePower);
            Globals.screenShake.endAt = Date.now() + 500;
            Globals.screenShake.teleport = 1; // Trigger Teleport Effect
            SFX.restart();

        }
        Globals.keys['Digit0'] = false; // consume key
    }

    // Check for Space Bar interaction (Key Unlock)
    // Check for Space Bar interaction (Key Unlock) -- REMOVED (Handled in main loop)

}

export function updatePortal() {
    if (!Globals.portal.active) return;
    const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`;
    // Only interact if active
    // if (!Globals.roomData.isBoss) return; // Allow anywhere per user request
    const dist = Math.hypot(Globals.player.x - Globals.portal.x, Globals.player.y - Globals.portal.y);
    if (dist < 30) {

        let shardsCollected = false;

        // Check for Warning Feature
        const nextLevel = Globals.roomData.nextLevel !== undefined ? Globals.roomData.nextLevel : Globals.gameData.nextLevel;
        const welcomeScreen = Globals.roomData.welcomeScreen !== undefined ? Globals.roomData.welcomeScreen : Globals.gameData.welcomeScreen;
        const completedItMate = Globals.roomData.completedItMate !== undefined ? Globals.roomData.completedItMate : Globals.gameData.completedItMate;
        const hasNextLevel = nextLevel && nextLevel.trim() !== "";
        const isSpecialRoom = ['start', 'matrix', 'home', 'upgrade'].includes(Globals.roomData.type) || ['start', 'matrix', 'home', 'upgrade'].includes(Globals.roomData._type) || Globals.roomData.inactivePortal;
        // A Boss Room portal is NEVER inactive
        const isInactivePortal = !Globals.roomData.isBoss && ((!hasNextLevel && !welcomeScreen && !completedItMate) || isSpecialRoom);

        if (Globals.gameData.portalWarning && Globals.groundItems.length > 0 && !isInactivePortal) {

            // Auto-collect shards and evaluate if any real items remain
            const realItems = [];
            for (let i = Globals.groundItems.length - 1; i >= 0; i--) {
                const item = Globals.groundItems[i];
                if (item.data && item.data.type === 'shard') {
                    // Auto-collect the shard
                    pickupItem(item, "You");
                    Globals.groundItems.splice(i, 1);
                    shardsCollected = true;
                } else {
                    realItems.push(item);
                }
            }

            // Only fire modal if REAL items (not just shards) are left, its an active portal, and not the final boss
            if (realItems.length > 0 && !completedItMate) {
                if (!Globals.portal.warningActive) {
                    Globals.portal.warningActive = true;
                    // Pause input manually
                    Globals.inputDisabled = true;

                    // Pop Modal (via Global window export)
                    if (window.showPortalWarningModal) {
                        window.showPortalWarningModal(realItems.length);
                    }
                }
                return;
            }
        }

        // 4. Inactive / Tutorial Portals
        if (isInactivePortal) {
            log("Inactive portal touched. Ignoring logic.");
            return;
        }

        // WIN GAME (Default Transition)
        if (!Globals.portal.transitioning) {
            Globals.portal.transitioning = true;
            Globals.inputDisabled = true; // prevent moving while waiting

            if (shardsCollected) {
                setTimeout(() => {
                    Globals.inputDisabled = false;
                    handleLevelComplete();
                }, 1000);
            } else {
                Globals.inputDisabled = false;
                handleLevelComplete();
            }
        }
    }
}

// Helper to scrap items -> Now converts to Red Shards if configured
function convertItemsToScrap(cx, cy) {
    let scrappedCount = 0;
    const scrapRange = 100; // Pixel radius to suck in items

    // Check Config
    const usePortalReward = Globals.gameData.rewards?.shards?.red?.enterPortal?.custom === true;

    for (let i = Globals.groundItems.length - 1; i >= 0; i--) {
        const item = Globals.groundItems[i];
        const dist = Math.hypot(item.x - cx, item.y - cy);

        if (dist < scrapRange) {

            if (usePortalReward) {
                // Convert to Red Shards - DIRECT AWARD (Auto-Pickup)
                const amount = boostShards('red', calculateShardDrop('red', 'enterPortal', null));

                // Add to inventory directly
                Globals.player.inventory.redShards = (Globals.player.inventory.redShards || 0) + amount;
                Globals.player.redShards = Globals.player.inventory.redShards; // Sync legacy property if used

                // Visual Feedback
                spawnFloatingText(item.x, item.y, `+${amount} Shards`, "#e74c3c");

                // Optional: Spawn a particle effect or "ghost" shard flying to UI?
                // For now, text confirms it.
            } else {
                // Legacy Scrap Logic
                Globals.player.scrap = (Globals.player.scrap || 0) + 10;
                spawnFloatingText(item.x, item.y, "+10 Scrap", "#f1c40f");
            }

            // Remove item
            Globals.groundItems.splice(i, 1);
            scrappedCount++;
        }
    }
    return scrappedCount;
}

export function handleLevelComplete() {
    // GUARD: Prevent multiple triggers
    if (Globals.portal && !Globals.portal.active) return;
    if (Globals.portal) Globals.portal.active = false;
    Globals.handleLevelComplete = handleLevelComplete; // Expose for UI.js
    emit(EVENTS.LEVEL_COMPLETE, { level: Globals.gameData.name || null });

    // 0. Handle Unlocks (First priority as requested)
    const roomUnlocks = Globals.roomData.unlocks || [];
    const foundUnlocks = Globals.foundUnlocks || [];
    const allUnlocks = [...roomUnlocks, ...foundUnlocks];
    const uniqueUnlocks = [...new Set(allUnlocks)];

    if (uniqueUnlocks.length > 0) {
        if (Globals.handleUnlocks) {
            Globals.handleUnlocks(uniqueUnlocks).then(() => {
                proceedLevelComplete();
            });
            return;
        }
    }
    proceedLevelComplete();
}

function proceedLevelComplete() {
    // Save Stats before transition
    saveGameStats();

    // Track Level Split
    if (Globals.levelStartTime) {
        const split = Date.now() - Globals.levelStartTime;
        Globals.levelSplits = Globals.levelSplits || [];

        // Store Object: { name, time }
        const levelName = Save.str(KEYS.CURRENT_LEVEL_NAME) || Globals.gameData.name || `Level ${Globals.levelSplits.length + 1}`;
        Globals.levelSplits.push({
            name: levelName,
            time: split
        });
        Save.set(KEYS.LEVEL_SPLITS, Globals.levelSplits);
    }

    const nextLevel = Globals.roomData.nextLevel !== undefined ? Globals.roomData.nextLevel : Globals.gameData.nextLevel;
    const welcomeScreen = Globals.roomData.welcomeScreen !== undefined ? Globals.roomData.welcomeScreen : Globals.gameData.welcomeScreen;
    const completedItMate = Globals.roomData.completedItMate !== undefined ? Globals.roomData.completedItMate : Globals.gameData.completedItMate;
    const hasNextLevel = nextLevel && nextLevel.trim() !== "";

    // 1. Always go to welcome screen
    if (hasNextLevel && welcomeScreen === true && completedItMate === false) {
        log("Level Complete. Returning to Welcome Screen. Pending Next Level:", nextLevel);
        // The loadout carries on past the welcome screen
        saveLoadout();
        Save.set(KEYS.LOADOUT_CARRIED, 'true');
        Save.set(KEYS.TRANSITION, 'true');
        Save.set(KEYS.CURRENT_LEVEL, nextLevel);
        Save.set(KEYS.PLAYER_STATE, Globals.player);
        if (Globals.goToWelcome) Globals.goToWelcome(true);
        return;
    }

    // 2. Always go to end credits
    if (hasNextLevel && welcomeScreen === false && completedItMate === true) {
        const endTime = Date.now();
        const duration = endTime - Globals.runStartTime;
        Globals.SessionRunTime = duration;
        Globals.NumberOfSessionRuns++;

        if (Globals.BestRunTime === 0 || duration < Globals.BestRunTime) {
            Globals.BestRunTime = duration;
            Save.set(KEYS.BEST_RUN_TIME, duration);
        }
        Save.set(KEYS.NUMBER_OF_RUNS, Globals.NumberOfRuns);
        Globals.gameBeatCount++;
        Globals.gameBeatSessionCount++;
        saveGameStats();
        emit(EVENTS.GAME_WON);

        // RESTORE BASE WEAPONS ON GAME COMPLETE
        // So a new game inherits standard defaults (e.g. from Level 2) instead of endgame loadouts
        forgetRun();

        Save.remove(KEYS.PLAYER_STATE);
        Globals.gun = {};
        Globals.bomb = {};

        showCredits();
        return;
    }

    // 3. Always go to next level
    if (hasNextLevel && welcomeScreen === false && completedItMate === false) {
        log("Proceeding to Next Level:", nextLevel);
        // Carry the loadout (with modifiers) into the next level
        saveLoadout();
        Save.set(KEYS.LOADOUT_CARRIED, 'true');
        Save.set(KEYS.TRANSITION, 'true');
        Save.set(KEYS.CURRENT_LEVEL, nextLevel);
        Save.set(KEYS.PLAYER_STATE, Globals.player);
        Globals.loadRoom(true, nextLevel, true); // initGame (set in Game.js; importing it here would be circular)
        return;
    }

    // 4. Inactive / Tutorial Portals (No transition logic defined)
    if (!hasNextLevel && !welcomeScreen && !completedItMate) {
        log("Inactive portal touched. Ignoring logic.");
        if (Globals.portal) Globals.portal.transitioning = false;
        Globals.inputDisabled = false;
        return;
    }

    // 5. Any other configuration throw an error
    console.error("INVALID LEVEL TRANSITION CONFIGURATION!", { nextLevel, welcomeScreen, completedItMate });
    //if (window.alert) alert("INVALID PORTAL CONFIGURATION. Check console errors.");
}

// --- DAMAGE & SHIELD LOGIC ---
// (for modules that can't import this one without a loop: the mirror in ModifierEffects.js)
Globals.takeDamage = (amount) => takeDamage(amount);

// opts.everyTime: the hit-flash invulnerability doesn't stop it (each fall into a pit costs 1)
export function takeDamage(amount, opts = {}) {
    // 0. CHECK GODMODE
    if (Globals.gameData.debug?.godMode) {
        log("BLOCKED DAMAGE! (God Mode Enabled)");
        return;
    }

    // Nothing can hurt you in the trophy room
    if (inTrophyRoom()) return;

    // 0. GLOBAL IMMUNITY CHECK (Room Freeze / I-Frames)
    // Applies to BOTH Shield and HP
    const now = Date.now();
    const until = Globals.player.invulnUntil || 0;

    if (Globals.player.invuln || (now < until && !opts.everyTime) || Globals.gameData.debug?.godMode) {
        log(`BLOCKED DAMAGE! (Shield/HP Safe/GodMode). Rem Invul: ${until - now}ms`);
        return;
    }

    // 1. Check Shield
    if (Globals.player.shield?.active && Globals.player.shield.hp > 0) {
        Globals.player.shield.hp -= amount;
        SFX.click(0.5); // Shield hit sound (reuse click or new sound)

        // Overflow damage?
        if (Globals.player.shield.hp < 0) {
            // Optional: Surplus damage hits player?
            // For now, let's say shield break absorbs the full blow but breaks
            Globals.player.shield.hp = 0;
            SFX.explode(0.2); // Shield break sound
        }

        // Reset Regen Timer
        Globals.player.shield.lastHit = Date.now();
        return; // Damage absorbed
    }

    // 2. Health Damage
    Globals.player.hp -= amount;
    Globals.player.tookDamageInRoom = true;
    emit(EVENTS.PLAYER_HURT, { amount, hp: Globals.player.hp });
    Globals.perfectStreak = 0; // Failed Streak (Hit)
    Globals.noDamageStreak = 0; // No Damage Reset
    SFX.playerHit();

    // Trigger I-Frames
    // Use config timer, default 1000
    const iFrameDuration = Globals.player.invulHitTimer || 1000;
    Globals.player.invulnUntil = Date.now() + iFrameDuration;

    updateUI();
}

export function updateShield() {
    if (!Globals.player.shield?.active) return;

    // Debug only occasionally
    if (Math.random() < 0.005) {
        // log(`Shield Debug: Active=${player.shield.active}, HP=${player.shield.hp}/${player.shield.maxHp}, RegenActive=${player.shield.regenActive}, TimeSinceHit=${Math.round(now - (player.shield.lastHit || 0))}`);
    }

    if (!Globals.player.shield.regenActive) return;

    const now = Date.now();
    const regenDelay = Globals.player.shield.regenTimer || 1000;
    const lastHit = Globals.player.shield.lastHit || 0;
    const timeSinceHit = now - lastHit;

    // Only regen if we haven't been hit recently AND HP is not full
    if (timeSinceHit > 2000) {
        if (Globals.player.shield.hp < Globals.player.shield.maxHp) {
            // Regen tick
            if (!Globals.player.shield.lastRegen || now - Globals.player.shield.lastRegen > regenDelay) {
                Globals.player.shield.hp = Math.min(Globals.player.shield.hp + (Globals.player.shield.regen || 1), Globals.player.shield.maxHp);
                Globals.player.shield.lastRegen = now;
                // log(`Shield Regen Tick: +${player.shield.regen || 1} -> ${player.shield.hp}`);
            }
        }
    } else {
        // if (Math.random() < 0.01) log(`Shield Regen Paused: Hit ${Math.round(timeSinceHit)}ms ago`);
    }
}

// export function playerHit(en, invuln = false, knockback = false, shakescreen = false) {
// Refactored for Solidity vs Invulnerability Separation
export function playerHit(en, checkInvuln = true, applyKnockback = false, shakescreen = false) {

    // 1. DAMAGE CHECK (Invulnerability)
    // If checkInvuln is true (default), we verify I-frames
    // 1. DAMAGE CHECK (Invulnerability)
    let applyDamage = true;
    if (checkInvuln) {
        const now = Date.now();
        const until = Globals.player.invulnUntil || 0;
        if (Globals.player.invuln || (now < until && !en.ignoreInvuln)) {
            applyDamage = false;
            // log("Invuln Active - Damage Blocked");
        }
    }

    // Apply Damage if applicable
    if (applyDamage) {
        takeDamage(en.damage || 1);
    }

    // 2. PHYSICS CHECK (Solidity)
    // Default solid to true if undefined
    const playerIsSolid = (Globals.player.solid !== undefined) ? Globals.player.solid : true;
    const enemyIsSolid = (en.solid !== undefined) ? en.solid : true;

    // DEBUG: Verify Solidity
    // log(`Hit Physics: PlayerSolid=${player.solid}, IsSolid=${playerIsSolid}, EnemySolid=${enemyIsSolid}, Apply=${applyKnockback}`);

    if (applyKnockback && playerIsSolid && enemyIsSolid) {
        let dx = Globals.player.x - en.x;
        let dy = Globals.player.y - en.y;

        // If dx/dy are zero (perfect overlap), pick a random direction
        if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) {
            const angle = Math.random() * Math.PI * 2;
            dx = Math.cos(angle);
            dy = Math.sin(angle);
        }

        const len = Math.hypot(dx, dy);
        const nx = dx / len;
        const ny = dy / len;
        const padding = 6;
        const targetDist = en.size + Globals.player.size + padding;
        const needed = targetDist - len;

        if (needed > 0) {
            // Push player away
            Globals.player.x += nx * needed;
            Globals.player.y += ny * needed;
            // A bounce that doesn't hurt (you can't be hurt just now) still thuds. Hurt, takeDamage makes the sound.
            // (a few times a second at most: you can stay pressed against it)
            const now = Date.now();
            if (!applyDamage && now >= (Globals.player.nextBump || 0)) {
                Globals.player.nextBump = now + 250;
                SFX.bump();
            }
        }

        // Clamp to bounds
        Globals.player.x = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.width - BOUNDARY - Globals.player.size, Globals.player.x));
        Globals.player.y = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.height - BOUNDARY - Globals.player.size, Globals.player.y));
    }

    if (shakescreen) {
        const shakePower = (en.shake || 8) * (120 / 40);
        Globals.screenShake.power = Math.max(Globals.screenShake.power, shakePower);
        Globals.screenShake.endAt = Date.now() + (en.shakeDuration || 200);
    }
}

export function updateMovementAndDoors(doors, roomLocked) {
    // 0. FREEZE if in Portal Scrap Logic
    if (typeof Globals.portal !== 'undefined' && Globals.portal.active && Globals.portal.scrapping) {
        // Optional: Pull player to center?
        const dx = Globals.portal.x - Globals.player.x;
        const dy = Globals.portal.y - Globals.player.y;
        Globals.player.x += dx * 0.1;
        Globals.player.y += dy * 0.1;
        return;
    }

    // At the claw machine's controls you stand still: your moves steer the claw (Puzzles.js)
    if (onControls()) return;

    // --- PHYSICS MOMENTUM (Knockback/Slide) ---
    if (Math.abs(Globals.player.vx || 0) > 0.1 || Math.abs(Globals.player.vy || 0) > 0.1) {
        Globals.player.x += (Globals.player.vx || 0);
        Globals.player.y += (Globals.player.vy || 0);

        // Friction
        Globals.player.vx *= 0.9;
        Globals.player.vy *= 0.9;

        // Stop if negligible
        if (Math.abs(Globals.player.vx) < 0.1) Globals.player.vx = 0;
        if (Math.abs(Globals.player.vy) < 0.1) Globals.player.vy = 0;

        // Boundary clamp for momentum: your edge stops at the wall, as when you walk (Chris, 20 Dec)
        const s = Globals.roomShrinkSize || 0;
        const p = Globals.player, b = p.size || 0;
        p.x = Math.max(BOUNDARY + s + b, Math.min(Globals.canvas.width - BOUNDARY - s - b, p.x));
        p.y = Math.max(BOUNDARY + s + b, Math.min(Globals.canvas.height - BOUNDARY - s - b, p.y));
    }

    // --- 4. MOVEMENT & DOOR COLLISION ---
    // TRACK INPUT VECTOR for Diagonals
    const [inputDx, inputDy] = moveVector();

    // Update last move only if there is input
    if (inputDx !== 0 || inputDy !== 0) {
        Globals.player.lastMoveX = inputDx;
        Globals.player.lastMoveY = inputDy;
    }

    // Up or down first, then left or right
    for (const [dx, dy, dir] of [[0, inputDy, inputDy < 0 ? 'top' : 'bottom'], [inputDx, 0, inputDx < 0 ? 'left' : 'right']]) {
        if (dx || dy) {
            // player.lastMoveX = dx; player.lastMoveY = dy; // REMOVED: Managed by vector above
            const door = doors[dir] || { active: 0, locked: 0, hidden: 0 };

            // Reference center for alignment
            let doorRef = (dir === 'top' || dir === 'bottom') ? (door.x ?? Globals.canvas.width / 2) : (door.y ?? Globals.canvas.height / 2);
            let playerPos = (dir === 'top' || dir === 'bottom') ? Globals.player.x : Globals.player.y;

            const inDoorRange = playerPos > doorRef - (DOOR_SIZE / 2) && playerPos < doorRef + (DOOR_SIZE / 2);
            // canPass checks if bomb or key removed the 'locked' status
            // If door.forcedOpen is true, we ignore roomLocked
            const canPass = door.active && !door.locked && !door.hidden && (!roomLocked || door.forcedOpen);

            if (dx !== 0) {
                const nextX = Globals.player.x + dx * Globals.player.speed;
                // Movement Constraints with Shrink
                const shrink = Globals.roomShrinkSize || 0;
                let limit = 0;

                // (the wall stops your edge, not your middle: half in the wall you could slip past a crate set a
                // little off it, but only from some angles. A door you can go through still lets you on through)
                const body = Globals.player.size || 0;
                if (dx < 0) { // Moving Left
                    limit = BOUNDARY + shrink + body;
                } else { // Moving Right
                    limit = Globals.canvas.width - BOUNDARY - shrink - body;
                }

                // Restore Bomb Collision (Horizontal)
                let collided = false;
                let hitMoveable = false;

                // Home Room Statics Collision
                if (Globals.roomData.type === 'home' || Globals.roomData._type === 'home') {
                    const size = Globals.player.size;
                    const bedCheck = nextX + size > 50 && nextX - size < 130 && Globals.player.y + size > 50 && Globals.player.y - size < 190;
                    // Circle collision for table at 200, 200, radius 45
                    const distTable = Math.hypot(nextX - 300, Globals.player.y - 200);
                    const tableCheck = distTable < 45 + size;
                    const tvCheck = nextX + size > 260 && nextX - size < 380 && Globals.player.y + size > -20 && Globals.player.y - size < 60;
                    //check piggy bank at (100, 320)
                    const pbCheck = nextX + size > 75 && nextX - size < 125 && Globals.player.y + size > 300 && Globals.player.y - size < 340;
                    if (bedCheck || tableCheck || tvCheck || pbCheck) {
                        collided = true;
                    }
                }

                // Room obstacles (walls, crates)
                // (walking into a push block shoves it along first)
                const blockX = obstacleAt(nextX, Globals.player.y, Globals.player.size, 'player');
                if (blockX?.type === 'block') pushBlock(blockX, dx * Globals.player.speed, 0);
                if (obstacleBlocks(nextX, Globals.player.y, Globals.player.size, 'player')) collided = true;

                Globals.bombs.forEach(b => {
                    if (b.solid && !b.exploding) {
                        const dist = Math.hypot(nextX - b.x, Globals.player.y - b.y);
                        // (only a step further in: already overlapping one, you can always walk out of it)
                        if (dist < Globals.player.size + (b.baseR || 15) && dist < Math.hypot(Globals.player.x - b.x, Globals.player.y - b.y)) {
                            collided = true;
                            // Check if moveable
                            if (b.moveable) {
                                // Add impulse instead of setting position
                                const mass = b.physics?.mass ?? 1.5;
                                b.vx += dx * mass;
                                hitMoveable = true;
                            }
                        }
                    }
                });

                // Correct logic:
                // Normal wall: Cannot pass limit.
                // Door: Can pass limit IF in range.

                // Check if we are trying to cross the limit
                const crossingLimit = (dx < 0 && nextX < limit) || (dx > 0 && nextX > limit);

                if (!collided && (!crossingLimit || (inDoorRange && canPass))) {
                    Globals.player.x = nextX;
                } else if (collided && !hitMoveable) {
                    Globals.player.x = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.width - BOUNDARY - Globals.player.size, Globals.player.x));
                } else if (crossingLimit && !canPass && inDoorRange) {
                    // A shut door stops you right up against it. (It used to stop you a step short, up to your
                    // speed away, which could be too far to use it: a locked door wouldn't take your key.)
                    if (!collided) Globals.player.x = limit;
                } else if (crossingLimit && !collided && !inDoorRange) {
                    Globals.player.x = limit; // right up against the wall, wherever you came from
                }
            } else {
                const limit = dy < 0 ? BOUNDARY : Globals.canvas.height - BOUNDARY;
                const nextY = Globals.player.y + dy * Globals.player.speed;
                let collided = false;
                let hitMoveable = false;

                // Home Room Statics Collision (Vertical)
                if (Globals.roomData.type === 'home' || Globals.roomData._type === 'home') {
                    const size = Globals.player.size;
                    const bedCheck = Globals.player.x + size > 50 && Globals.player.x - size < 130 && nextY + size > 50 && nextY - size < 190;
                    const distTable = Math.hypot(Globals.player.x - 300, nextY - 200);
                    const tableCheck = distTable < 45 + size;
                    const tvCheck = Globals.player.x + size > 260 && Globals.player.x - size < 380 && nextY + size > -20 && nextY - size < 60;
                    // Piggy Bank collision box (100, 320)
                    const pbCheck = Globals.player.x + size > 75 && Globals.player.x - size < 125 && nextY + size > 300 && nextY - size < 340;

                    if (bedCheck || tableCheck || tvCheck || pbCheck) {
                        collided = true;
                    }
                }

                // Room obstacles (walls, crates)
                const blockY = obstacleAt(Globals.player.x, nextY, Globals.player.size, 'player');
                if (blockY?.type === 'block') pushBlock(blockY, 0, dy * Globals.player.speed);
                if (obstacleBlocks(Globals.player.x, nextY, Globals.player.size, 'player')) collided = true;

                // Bomb Collision (Vertical)
                Globals.bombs.forEach(b => {
                    if (b.solid && !b.exploding) {
                        const dist = Math.hypot(Globals.player.x - b.x, nextY - b.y);
                        if (dist < Globals.player.size + (b.baseR || 15) && dist < Math.hypot(Globals.player.x - b.x, Globals.player.y - b.y)) { // (as above)
                            collided = true;
                            // Check if moveable
                            if (b.moveable) {
                                // Add impulse
                                const mass = b.physics?.mass ?? 1.5;
                                b.vy += dy * mass;
                                hitMoveable = true;
                            }
                        }
                    }
                });

                // Y-Axis Constraints with Shrink
                const shrink = Globals.roomShrinkSize || 0;
                let limitY = 0;
                const bodyY = Globals.player.size || 0; // (your edge, as above)
                if (dy < 0) { // Up
                    limitY = BOUNDARY + shrink + bodyY;
                } else { // Down
                    limitY = Globals.canvas.height - BOUNDARY - shrink - bodyY;
                }

                const crossingLimit = (dy < 0 && nextY < limitY) || (dy > 0 && nextY > limitY);

                if (!collided && (!crossingLimit || (inDoorRange && canPass))) {
                    Globals.player.y = nextY;
                } else if (crossingLimit && !collided) {
                    Globals.player.y = limitY; // right up against the wall, or a shut door (see the same above)
                } else if (collided && !hitMoveable) {
                    Globals.player.y = Math.max(BOUNDARY + Globals.player.size + shrink, Math.min(Globals.canvas.height - BOUNDARY - Globals.player.size - shrink, Globals.player.y));
                }
            }
        }
    }

    // --- APPLY ROOM SHRINK CONSTRAINT ---
    if (Globals.roomShrinkSize > 0) {
        const s = Globals.roomShrinkSize;
        const p = Globals.player;

        // Push player inward
        if (p.x < s + p.size) p.x = s + p.size;
        if (p.x > Globals.canvas.width - s - p.size) p.x = Globals.canvas.width - s - p.size;
        if (p.y < s + p.size) p.y = s + p.size;
        if (p.y > Globals.canvas.height - s - p.size) p.y = Globals.canvas.height - s - p.size;
    }
}

export function drawPlayer() {
    if (Globals.portal?.transitioning || Globals.portal?.warningActive) return;
    Globals.ctx.save();
    drawBigger(Globals.ctx, Globals.player);
    drawPlayerBody();
    Globals.ctx.restore();
}

function drawPlayerBody() {
    const now = Date.now();
    // 4. --- PLAYER ---
    log(Globals.player.gun)
    // Gun Rendering (Barrels). Collected first and drawn below: with the 3D glasses on, every side
    // goes under every top, or a gun with many barrels (360, geometry) is a muddle of sides.
    const barrels = [];
    // The pacifier has no bullets but is still a gun you hold: it gets a barrel (its own: pastel, with a flower)
    const pacifier = Globals.gun?.name === 'pacifier';
    if (Globals.gun && Globals.gun.Bullet && (!Globals.gun.Bullet.NoBullets || pacifier)) {
        const drawBarrel = (angle) => barrels.push(angle);

        // 1. Main Barrel (Based on Last Shooting Direction, then Movement)
        let aimAngle = 0;
        // Check Input (Real-time override)
        const [shootX, shootY] = aimVector();

        if (shootX !== 0 || shootY !== 0) {
            aimAngle = Math.atan2(shootY, shootX);
            // Update lastShoot if actively pressing keys (failsafe if updateShooting lags)
            Globals.player.lastShootX = shootX;
            Globals.player.lastShootY = shootY;
        }
        // FIX: Prioritize MOVEMENT direction if not actively shooting. 
        // User requesting: "if you are moving and not shooting he should be facing the way he is moving"
        else if (Globals.player.lastMoveX || Globals.player.lastMoveY) {
            aimAngle = Math.atan2(Globals.player.lastMoveY, Globals.player.lastMoveX);
        }
        // Fallback to last shoot direction only if no movement? Or maybe just remove this fallback entirely
        // to strictly follow movement. But let's keep it as a last resort if stationary?
        // Actually, if stationary (lastMoveX=0), we want to face last move direction usually.
        // The above 'else if' covers "lastMove". 
        // So we just need to ensure we don't accidentally use 'lastShoot' when moving.
        else if (Globals.player.lastShootX || Globals.player.lastShootY) {
            // Use Last Shot Direction only if no movement data (e.g. start of game? or purely stationary shooting?)
            aimAngle = Math.atan2(Globals.player.lastShootY, Globals.player.lastShootX);
        }
        drawBarrel(aimAngle);

        // 2. Reverse Fire
        if (Globals.gun.Bullet?.reverseFire) {
            drawBarrel(aimAngle + Math.PI);
        }

        // 3. Multi-Directional
        if (Globals.gun.Bullet?.multiDirectional?.active) {
            const md = Globals.gun.Bullet.multiDirectional;
            if (md.fireNorth) drawBarrel(-Math.PI / 2);
            if (md.fireEast) drawBarrel(0);
            if (md.fireSouth) drawBarrel(Math.PI / 2);
            if (md.fireWest) drawBarrel(Math.PI);

            // 360 Mode
            if (md.fire360) {
                for (let i = 0; i < 8; i++) {
                    drawBarrel(i * (Math.PI / 4));
                }
            }
        }
    }

    const barrel = (angle, draw) => {
        Globals.ctx.save();
        Globals.ctx.translate(Globals.player.x, Globals.player.y);
        Globals.ctx.rotate(angle);
        draw();
        Globals.ctx.restore();
    };
    const BARREL = pacifier ? "#ffc0d9" : "#555";
    barrels.forEach(a => barrel(a, () => boxSides(Globals.ctx, 0, -4, Globals.player.size + 10, 8, BARREL, 8)));

    const isInv = Globals.player.invuln || now < (Globals.player.invulnUntil || 0);
    Globals.ctx.fillStyle = isInv ? (Globals.player.invulColour || 'rgba(255,255,255,0.7)') : (Globals.player.colour || '#5dade2');

    const bodyPath = c => {
        const { x, y, size, shape } = Globals.player;
        if (shape === 'square') c.rect(x - size, y - size, size * 2, size * 2);
        else if (shape === 'triangle') { c.moveTo(x, y - size); c.lineTo(x + size, y + size); c.lineTo(x - size, y + size); c.closePath(); }
        else c.arc(x, y, size, 0, Math.PI * 2);
    };
    drawSides(Globals.ctx, bodyPath, Globals.player.colour || '#5dade2', 14);

    // Barrel tops, then the body on top of them
    barrels.forEach(a => barrel(a, () => {
        Globals.ctx.fillStyle = BARREL;
        Globals.ctx.fillRect(0, -4, Globals.player.size + 10, 8); // Extend 10px beyond center
        drawTopEdge(Globals.ctx, c => c.rect(0, -4, Globals.player.size + 10, 8), BARREL);
        if (pacifier) { // a little flower in the muzzle
            const tip = Globals.player.size + 12;
            Globals.ctx.fillStyle = '#ffffff';
            for (let k = 0; k < 5; k++) {
                const a = k * Math.PI * 2 / 5;
                Globals.ctx.beginPath(); Globals.ctx.arc(tip + Math.cos(a) * 4, Math.sin(a) * 4, 3, 0, Math.PI * 2); Globals.ctx.fill();
            }
            Globals.ctx.fillStyle = '#f1c40f';
            Globals.ctx.beginPath(); Globals.ctx.arc(tip, 0, 2.5, 0, Math.PI * 2); Globals.ctx.fill();
        }
    }));
    Globals.ctx.fillStyle = isInv ? (Globals.player.invulColour || 'rgba(255,255,255,0.7)') : (Globals.player.colour || '#5dade2');
    Globals.ctx.beginPath();
    if (Globals.player.shape === 'square') {
        // Draw Square centered
        Globals.ctx.fillRect(Globals.player.x - Globals.player.size, Globals.player.y - Globals.player.size, Globals.player.size * 2, Globals.player.size * 2);
    } else if (Globals.player.shape === 'triangle') {
        // Draw Triangle centered
        Globals.ctx.moveTo(Globals.player.x, Globals.player.y - Globals.player.size);
        Globals.ctx.lineTo(Globals.player.x + Globals.player.size, Globals.player.y + Globals.player.size);
        Globals.ctx.lineTo(Globals.player.x - Globals.player.size, Globals.player.y + Globals.player.size);
        Globals.ctx.closePath();
        Globals.ctx.fill();
    } else {
        // Default Circle
        Globals.ctx.arc(Globals.player.x, Globals.player.y, Globals.player.size, 0, Math.PI * 2);
        Globals.ctx.fill();
    }
    // With the 3D glasses: a rim where the top meets its sides, and a shine on top
    drawTopEdge(Globals.ctx, bodyPath, Globals.player.colour || '#5dade2', { x: Globals.player.x, y: Globals.player.y, r: Globals.player.size });

    // --- SHIELD RENDERING ---
    // A glowing bubble round you: brighter and thicker the more it has left, and it flashes when hit
    const shield = Globals.player.shield;
    if (shield?.active && shield.hp > 0) {
        const p = Globals.player, ctx = Globals.ctx, colour = shield.colour || SHIELD_COLOUR;
        const left = Math.max(0, Math.min(1, shield.hp / (shield.maxHp || 1)));
        const hit = Date.now() - (shield.lastHit || 0) < 150;
        const r = p.size + 9 + Math.sin(Date.now() / 250) * 1.5;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = colour;
        ctx.globalAlpha = hit ? 0.35 : 0.12;
        ctx.fill();
        ctx.strokeStyle = hit ? 'white' : colour;
        ctx.lineWidth = 2 + 2 * left;
        ctx.shadowColor = colour;
        ctx.shadowBlur = 12;
        ctx.globalAlpha = 0.5 + 0.5 * left;
        ctx.stroke();
        ctx.restore();
    }

    // --- SHIELD BAR (Above Reload/Cooldown) ---
    // Hide bar if shield is broken (hp <= 0)
    if (Globals.player.shield?.active && Globals.player.shield.hp > 0) {
        const barW = 40;
        const barH = 5;
        const barX = Globals.player.x - barW / 2;
        const barY = Globals.player.y - Globals.player.size - 30; // Above the reload/cooldown bar

        // Background
        Globals.ctx.fillStyle = "rgba(0,0,0,0.5)";
        Globals.ctx.fillRect(barX, barY, barW, barH);

        // Progress (HP)
        const shieldPct = Math.max(0, Math.min(Globals.player.shield.hp / Globals.player.shield.maxHp, 1));
        Globals.ctx.fillStyle = Globals.player.shield.colour || SHIELD_COLOUR; // Use shield color
        Globals.ctx.fillRect(barX, barY, barW * shieldPct, barH);

        // Border
        Globals.ctx.strokeStyle = "white";
        Globals.ctx.lineWidth = 1;
        Globals.ctx.strokeRect(barX, barY, barW, barH);
    }

    // --- RELOAD / COOLDOWN BAR ---
    // If reloading, show reload bar (Blue/Cyan)
    if (Globals.player.reloading) {
        const reloadPct = Math.min((now - Globals.player.reloadStart) / Globals.player.reloadDuration, 1);
        const barW = 40;
        const barH = 5;
        const barX = Globals.player.x - barW / 2;
        const barY = Globals.player.y - Globals.player.size - 25; // Slightly higher or same position

        // Background
        Globals.ctx.fillStyle = "rgba(0,0,0,0.5)";
        Globals.ctx.fillRect(barX, barY, barW, barH);

        // Progress
        Globals.ctx.fillStyle = "#00ffff"; // Cyan for reload
        Globals.ctx.fillRect(barX, barY, barW * reloadPct, barH);

        // Border
        Globals.ctx.strokeStyle = "white";
        Globals.ctx.lineWidth = 1;
        Globals.ctx.strokeRect(barX, barY, barW, barH);

        // Text label (Optional, maybe too small)
        // ctx.fillStyle = "white";
        // ctx.font = "10px Arial";
        // ctx.fillText("RELOAD", barX, barY - 2);

    } else {
        // --- COOLDOWN BAR ---
        const fireDelay = (Globals.gun.Bullet?.fireRate || 0.3) * 1000;
        const timeSinceShot = now - (Globals.player.lastShot || 0);
        const pct = Math.min(timeSinceShot / fireDelay, 1);

        if (pct < 1 && Globals.gun.Bullet?.fireRate > 4) { // Only draw if reloading AND long cooldown
            const barW = 40;
            const barH = 5;
            const barX = Globals.player.x - barW / 2;
            const barY = Globals.player.y - Globals.player.size - 15;

            // Background
            Globals.ctx.fillStyle = "rgba(0,0,0,0.5)";
            Globals.ctx.fillRect(barX, barY, barW, barH);

            // Progress
            Globals.ctx.fillStyle = "orange";
            Globals.ctx.fillRect(barX, barY, barW * pct, barH);

            // Border
            Globals.ctx.strokeStyle = "white";
            Globals.ctx.lineWidth = 1;
            Globals.ctx.strokeRect(barX, barY, barW, barH);
        }
    }
}
