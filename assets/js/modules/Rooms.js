// Rooms.js - Rooms: moving between rooms, spawning the player at a door, room locking/clearing and room bonuses.
// Moved out of Game.js unchanged (Dec 2026).
import { Globals } from './Globals.js';
import { emit, EVENTS } from './Events.js';
import { BOUNDARY, DOOR_REACH } from './Constants.js';
import { claimUpgrades, Save, KEYS } from './Storage.js';
import { addGunUpgrades } from './Permanence.js';
import { log, generateLore, showBanner, spawnFloatingText } from './Utils.js';
import { introMusic, SFX } from './Audio.js';
import { updateUI } from './UI.js';
import { renderDebugForm } from './Debug.js';
import { spawnEnemies, spawnRoomRewards } from './Entities.js';
import { maybeRedShards } from './Pickups.js';
import { spawnChests } from './Chests.js';
import { enterRoomFeatures } from './RoomFeatures.js';
import { spawnSwitches } from './Switches.js';
import { relocateOutOfObstacles } from './Obstacles.js';
import { updateRush } from './Enemies.js';
import { enemyEntries, rushPending } from './RushWaves.js';
import { aimVector, moveVector } from './RoomModifiers.js';
import { endModifier } from './ModifierEffects.js';
import { isMaze, isWrongTurn, wrongTurn, refillRooms, mazeHealthDrop } from './Maze.js';
import { isChase } from './Chase.js';
import { puzzlePending } from './Puzzles.js';
import { roomClearDrops, bonusDrops, keyBonusDrops, roomHardness, streakHardness, speedGoalFor, setAutoSpeedGoal, logSpeedyRecord, speedyOn } from './Rewards.js';

// Position player on opposite side of door (exactly on the boundary and centered on the DOOR)
export function spawnPlayer(dx, dy, data) {
    let requiredDoor = null;
    if (dx === 1) requiredDoor = "left";
    if (dx === -1) requiredDoor = "right";
    if (dy === 1) requiredDoor = "top";
    if (dy === -1) requiredDoor = "bottom";

    const door = (data.doors && data.doors[requiredDoor]) || { x: (data.width || 800) / 2, y: (data.height || 600) / 2 };

    // Use a safe offset > the door trigger threshold (t=50)
    const SAFE_OFFSET = 70; // Must be > 50

    if (dx === 1) {
        Globals.player.x = BOUNDARY + SAFE_OFFSET;
        Globals.player.y = door.y !== undefined ? door.y : (data.height || 600) / 2;
    }
    if (dx === -1) {
        Globals.player.x = (data.width || 800) - BOUNDARY - SAFE_OFFSET;
        Globals.player.y = door.y !== undefined ? door.y : (data.height || 600) / 2;
    }
    if (dy === 1) {
        Globals.player.y = BOUNDARY + SAFE_OFFSET;
        Globals.player.x = door.x !== undefined ? door.x : (data.width || 800) / 2;
    }
    if (dy === -1) {
        Globals.player.y = (data.height || 600) - BOUNDARY - SAFE_OFFSET;
        Globals.player.x = door.x !== undefined ? door.x : (data.width || 800) / 2;
    }
    // --- LATE BINDING: LORE & SPEECH & ANGRY MODE ---
    Globals.enemies.forEach(en => {
        // 1. Generate Lore if missing
        if (!en.lore && Globals.loreData) {
            en.lore = generateLore(en);
        }

        // 2. Global Angry Mode (Boss Killed)w
        if (Globals.bossKilled) {
            // Ghosts do NOT get angry
            if (en.type === 'ghost') return;

            en.mode = 'angry';
            en.alwaysAngry = true;
            en.angryUntil = Infinity;

            // Apply Angry Stats immediately
            const angryStats = Globals.gameData.enemyConfig?.modeStats?.angry;
            if (angryStats) {
                if (angryStats.damage) en.damage = (en.baseStats?.damage || en.damage || 1) * angryStats.damage;
                if (angryStats.speed) en.speed = (en.baseStats?.speed || en.speed || 1) * angryStats.speed;
                if (angryStats.color) en.color = angryStats.color;
            }
        }
    });
}

export function changeRoom(dx, dy) {
    // Maze levels: a wrong door leads back to the start room
    const { roomX, roomY } = Globals.player;
    const to = `${roomX + dx},${roomY + dy}`;
    const lost = isWrongTurn(`${roomX},${roomY}`, to);
    if (lost) {
        wrongTurn(to);
        dx = -roomX;
        dy = -roomY;
    }

    // An upgrade you paid for and left on the floor is yours anyway (Storage.js claimUpgrades)
    if (Globals.groundItems.some(i => i.data?.type === 'upgrade')) {
        Globals.groundItems = Globals.groundItems.filter(i => i.data?.type !== 'upgrade');
        if (claimUpgrades().some(u => u.type === 'gun')) addGunUpgrades(Globals.gun);
    }

    // Speech bubbles and "can't pick up" labels belong to the room you're leaving
    Globals.floatingTexts = Globals.floatingTexts.filter(ft => ft.type !== 'speech' && !ft.cantPickupFor);
    // Save cleared status of current room before leaving
    const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`;
    if (Globals.levelMap[currentCoord]) {
        // FILTER: Save only valid, living enemies (skip ghosts, dead, friendly)
        const survivors = Globals.enemies.filter(en => !en.isDead && en.type !== 'ghost' && en.ownerType !== 'player');

        // If enemies remain, save their state
        if (survivors.length > 0) {
            Globals.levelMap[currentCoord].savedEnemies = survivors.map(en => ({
                templateId: en.templateId, // Save the Lookup Key
                type: en.type,
                x: en.x,
                y: en.y,
                hp: en.hp,
                maxHp: en.maxHp, // If applicable
                moveType: en.moveType,
                solid: en.solid,
                indestructible: en.indestructible,
                isMinion: en.isMinion, // made by a gauntlet
                minionOf: en.minionOf,
                spawnerId: en.spawnerId,
                // Everything else that makes it this enemy: variant, shape, size, colour, speed, gun, mood, name
                state: { ...en, gunLoading: undefined, nextSpawnAt: undefined, hitTimer: 0 },
            }));
            Globals.levelMap[currentCoord].cleared = false;
        } else {
            // No survivors? Room is cleared.
            Globals.levelMap[currentCoord].savedEnemies = null;
            Globals.levelMap[currentCoord].cleared = true;
        }

        // SAVE BOMBS
        // Only save unexploded bombs. We save absolute 'explodeAt' so time passes while away.
        // The whole bomb, so it is the same one when you come back (remote control, solid, who it hurts, ...)
        const activeBombs = Globals.bombs.filter(b => !b.exploding && b.explodeAt > Date.now());
        if (activeBombs.length > 0) {
            Globals.levelMap[currentCoord].savedBombs = activeBombs.map(b => ({ ...b }));
            log(`Saved ${activeBombs.length} bombs in ${currentCoord}`);
        } else {
            Globals.levelMap[currentCoord].savedBombs = null;
        }

        // SAVE ITEMS (Ground Items)
        if (Globals.groundItems && Globals.groundItems.length > 0) {
            Globals.levelMap[currentCoord].savedItems = Globals.groundItems.map(i => ({
                x: i.x, y: i.y,
                type: i.type,
                name: i.name,
                data: i.data,
                vx: i.vx, vy: i.vy,
                color: i.color,
                pickupCooldown: i.pickupCooldown,
                stand: i.stand, choice: i.choice, treasure: i.treasure, // item room stands, hidden pickups
            }));
            log(`Saved ${Globals.groundItems.length} items in ${currentCoord}`);
        } else {
            Globals.levelMap[currentCoord].savedItems = null;
        }

        // SAVE CHESTS
        if (Globals.chests && Globals.chests.length > 0) {
            Globals.levelMap[currentCoord].savedChests = Globals.chests.map(c => ({
                id: c.id,
                x: c.x, y: c.y,
                width: c.width, height: c.height,
                config: c.config,
                state: c.state,
                locked: c.locked,
                hp: c.hp,
                manifest: c.manifest
            }));
        } else {
            Globals.levelMap[currentCoord].savedChests = null;
        }
    }

    if (lost) refillRooms(); // (after the room you are leaving has been saved)

    // Reset Room Specific Flags
    endModifier();
    Globals.player.tookDamageInRoom = false;

    // Check if door was locked or recently unlocked by a key
    let doorUsed = null;
    if (dx === 1) doorUsed = "right";
    if (dx === -1) doorUsed = "left";
    if (dy === 1) doorUsed = "bottom";
    if (dy === -1) doorUsed = "top";

    let keyWasUsedForThisRoom = false;
    if (!lost && doorUsed && Globals.roomData.doors && Globals.roomData.doors[doorUsed]) {
        if (Globals.roomData.doors[doorUsed].unlockedByKey) {
            keyWasUsedForThisRoom = true;
        }
    }

    Globals.player.roomX += dx;
    Globals.player.roomY += dy;
    const nextCoord = `${Globals.player.roomX},${Globals.player.roomY}`;

    // --- GOLDEN PATH LOGIC ---
    if (nextCoord === "0,0") {
        // Reset if back at start
        Globals.goldenPathIndex = 0;
        Globals.goldenPathFailed = false;
        log("Returned to Start.  Golden Path Reset.");
    } else if (isMaze()) {
        // Wrong turns never get this far (see the top), so this is the next step, a step back or a side room
        if (nextCoord === Globals.goldenPath[Globals.goldenPathIndex + 1]) Globals.goldenPathIndex++;
    } else if (!Globals.goldenPathFailed) {
        // Check if this is the next step in the path
        // path[0] is "0,0". path[1] is the first real step.
        // We want to be at path[goldenPathIndex + 1]
        const expectedCoord = Globals.goldenPath[Globals.goldenPathIndex + 1];

        if (nextCoord === expectedCoord) {
            Globals.goldenPathIndex++;
            log("Golden Path Progress:", Globals.goldenPathIndex);
        } else if (Globals.goldenPath.includes(nextCoord) && Globals.goldenPath.indexOf(nextCoord) <= Globals.goldenPathIndex) {
            // Just backtracking along the known path, do nothing
        } else {
            // Deviated!
            Globals.goldenPathFailed = true;
            log("Golden Path FAILED. Return to start to reset.");
        }
    }

    Globals.bullets = []; // Clear bullets on room entry
    Globals.bombs = []; // Clear bombs on room entry
    Globals.groundItems = []; // Clear items on room entry (Fix persistence bug)

    // RESTORE BOMBS
    if (Globals.levelMap[nextCoord] && Globals.levelMap[nextCoord].savedBombs) {
        const now = Date.now();
        Globals.levelMap[nextCoord].savedBombs.forEach(sb => {
            // "Keep Ticking" Logic:
            // If the bomb exploded while we were away (now > explodeAt), do NOT restore it.
            // (Or restore it as exploding? Usually better to just assume it's gone)
            if (now > sb.explodeAt) {
                // SIMULATED EXPLOSION
                // The bomb exploded while we were away. Check if it should have hit any doors.
                // We need to access the doors of the room we are ABOUT to enter.
                // Fortunately, we can access levelMap[nextCoord].roomData
                const targetRoom = Globals.levelMap[nextCoord].roomData;
                if (targetRoom && targetRoom.doors) {
                    // Check Logic similar to drawBombs collision
                    Object.entries(targetRoom.doors).forEach(([dir, door]) => {
                        let dX = door.x ?? (targetRoom.width || 800) / 2;
                        let dY = door.y ?? (targetRoom.height || 600) / 2;
                        if (dir === 'top') dY = 0; if (dir === 'bottom') dY = (targetRoom.height || 600);
                        if (dir === 'left') dX = 0; if (dir === 'right') dX = (targetRoom.width || 800);

                        // Max Radius (approximate if stored, else default)
                        const maxR = sb.maxR || 100;
                        if (Math.hypot(sb.x - dX, sb.y - dY) < maxR + 30) {
                            if (sb.openLockedDoors && (door.locked === 1 || door.locked === true)) {
                                door.locked = 0;
                                log(`Simulated Explosion: Unlocked ${dir} door`);
                            }
                            if (sb.openRedDoors) {
                                door.forcedOpen = true;
                                log(`Simulated Explosion: Blew open ${dir} red door`);
                            }
                            if (sb.openSecretRooms && door.hidden) {
                                door.hidden = false;
                                door.active = true;
                                log(`Simulated Explosion: Revealed ${dir} secret door`);
                            }
                        }
                    });
                }
                return;
            }

            Globals.bombs.push({ ...sb });
        });
        log(`Restored ${Globals.bombs.length} bombs in ${nextCoord}`);
    }

    // RESTORE ITEMS
    if (Globals.levelMap[nextCoord] && Globals.levelMap[nextCoord].savedItems) {
        Globals.levelMap[nextCoord].savedItems.forEach(si => {
            Globals.groundItems.push(si);
        });
        log(`Restored ${Globals.levelMap[nextCoord].savedItems.length} items for ${nextCoord}`);
    }

    // RESTORE CHESTS
    Globals.chests = [];
    if (Globals.levelMap[nextCoord] && Globals.levelMap[nextCoord].savedChests) {
        Globals.levelMap[nextCoord].savedChests.forEach(sc => {
            Globals.chests.push(sc);
        });
    } else if (Globals.levelMap[nextCoord]) {
        // If entering a room for first time OR no chests saved (but maybe existed?)
        // If visited but savedChests is null, implies no chests.
        // Wait. spawnChests should be called only if !visited?
        // But generateLevel creates "visitedRooms" entry? No.
        // Globals.visitedRooms only stores rooms we stepped in.
        // Globals.levelMap stores ALL generated rooms.
        // If we visited (has entry in visitedRooms?), then we use saved state.
        // If savedChests is null and visited, means 0 chests.
        // If NOT visited, spawn from template.

        if (!Globals.visitedRooms[nextCoord]) {
            spawnChests(Globals.levelMap[nextCoord].roomData);
        }
    }

    // Spawn Switches (Always reload from template for now)
    if (Globals.levelMap[nextCoord]) {
        spawnSwitches(Globals.levelMap[nextCoord].roomData);
    }

    // Check if Ghost should follow
    const ghostConfig = Globals.gameData.ghost || { spawn: true, roomGhostTimer: 10000, roomFollow: false };
    const activeGhost = Globals.enemies.find(e => e.type === 'ghost' && !e.isDead);
    const shouldFollow = Globals.ghostSpawned && ghostConfig.roomFollow && activeGhost;

    // Calculate Travel Time relative to the door we are exiting
    let travelTime = 0;
    if (shouldFollow) {
        // Determine exit door coordinates (where player is going)
        let doorX = Globals.player.x, doorY = Globals.player.y;
        if (dx === 1) { doorX = Globals.canvas.width; doorY = Globals.canvas.height / 2; } // Right
        else if (dx === -1) { doorX = 0; doorY = Globals.canvas.height / 2; } // Left
        else if (dy === 1) { doorX = Globals.canvas.width / 2; doorY = Globals.canvas.height; } // Bottom
        else if (dy === -1) { doorX = Globals.canvas.width / 2; doorY = 0; } // Top

        const dist = Math.hypot(activeGhost.x - doorX, activeGhost.y - doorY);
        // Speed ~1.2px/frame @ 60fps ~ 0.072px/ms -> ms = dist / 0.072 = dist * 13.8
        travelTime = dist * 14;
        log(`Ghost chasing! Distance: ${Math.round(dist)}, Travel Delay: ${Math.round(travelTime)}ms`);
    }

    Globals.ghostSpawned = false; // Reset Ghost flag (will respawn via timer hack if following)
    Globals.bulletsInRoom = 0;
    Globals.hitsInRoom = 0;
    Globals.killsInRoom = 0;
    // Transition to the pre-generated room
    const nextEntry = Globals.levelMap[nextCoord];
    if (nextEntry) {
        // RESET PORTAL STATE ON ROOM CHANGE
        // This ensures portals from other rooms (like Start/Matrix) don't bleed over.
        if (Globals.portal) {
            Globals.portal.active = false;
            Globals.portal.finished = false;
            Globals.portal.scrapping = false;
            Globals.portal.transitioning = false;
            Globals.portal.color = null; // Reset color override
            Globals.portal.x = 0;
            Globals.portal.y = 0;
        }

        Globals.roomData = nextEntry.roomData;

        // MUSIC SWITCH LOGIC (Trophy Room)
        if (Globals.introMusic) {
            let desiredTrack = Globals.levelMusic || Globals.gameData.introMusic;

            if (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy') {
                desiredTrack = Globals.gameData.trophyMusic || 'assets/music/trophyroom.mp3';
            }

            // Check if we need to switch
            // Use loose check for filename match to avoid full URL issues
            const currentFilename = Globals.introMusic.src ? Globals.introMusic.src.split('/').pop() : "";
            const targetFilename = desiredTrack ? desiredTrack.split('/').pop() : "";

            if (targetFilename && currentFilename !== targetFilename) {
                log("Switching Room Music:", currentFilename, "->", targetFilename);
                Globals.introMusic.src = desiredTrack;
                if (!Globals.musicMuted && Globals.gameData.music) {
                    Globals.introMusic.play().catch(e => console.warn("Music Switch Play Blocked", e));
                }
            }

        }
        const firstVisit = !Globals.visitedRooms[nextCoord];
        //only show intro if it is the first time 
        if (firstVisit) {
            Globals.roomIntroEndTime = Globals.roomData.showIntro ? (Date.now() + 2000) : 0;
        }
        Globals.visitedRooms[nextCoord] = nextEntry; // Add to visited for minimap
        if (document.getElementById('roomName')) document.getElementById("roomName").innerText = Globals.roomData.name || "Unknown Room";
        Globals.canvas.width = Globals.roomData.width || 800;
        Globals.canvas.height = Globals.roomData.height || 600;

        spawnPlayer(dx, dy, Globals.roomData);
        enterRoomFeatures(Globals.roomData, firstVisit); // treasure, item stands
        if (lost) Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2 }); // not through a door

        // REMOVE OLD FREEZE LOGIC
        // let freezeDelay = (player.roomX === 0 && player.roomY === 0) ? 0 : 1000;
        // if (roomData.isBoss) freezeDelay = 2000;

        // NEW ROOM FREEZE MECHANIC
        // "freezeTimer" config (default 2000ms), applies to Player Invuln AND Enemy Freeze
        const freezeDuration = (Globals.gameData.room && Globals.gameData.room.freezeTimer) ? Globals.gameData.room.freezeTimer : 2000;

        // Skip freeze only for very first start room if desired (optional, maybe keep it consistent)
        // const actualDuration = (player.roomX === 0 && player.roomY === 0) ? 0 : freezeDuration;
        const actualDuration = freezeDuration; // Use config consistently

        const now = Date.now();
        Globals.roomFreezeUntil = now + actualDuration;
        Globals.player.invulnUntil = Globals.roomFreezeUntil;
        Globals.roomStartTime = Globals.roomFreezeUntil; // Ghost timer starts AFTER freeze ends
        Globals.roomNativeStart = now; // ABSOLUTE START TIME (For Speedy Bonus Calculation)
        log("Globals.roomStartTime set to FreezeUntil: " + Globals.roomStartTime);

        log(`Room Freeze Active: ${actualDuration}ms (Enemies Frozen, Player Invulnerable)`);

        // GHOST FOLLOW LOGIC
        // If ghost was chasing and follow is on, fast-forward the timer so he appears immediately
        // EXCLUDE: Start, Boss, Shop, Home, Matrix
        const isExcluded = Globals.player.roomX === 0 && Globals.player.roomY === 0 ||
            Globals.roomData.isBoss ||
            Globals.roomData.type === 'shop' ||
            Globals.roomData._type === 'home' ||
            Globals.roomData._type === 'matrix';

        if (isChase() && !isExcluded) {
            // She is always right behind you, through the same door (see updateGhost)
            Globals.ghostEntry = { x: Globals.player.x, y: Globals.player.y, vx: dx * 2, vy: dy * 2 };
        } else if (shouldFollow && !isExcluded) {
            log("The Ghost follows you...");
            const timeAlreadyElapsed = ghostConfig.roomGhostTimer - travelTime;
            // Clamp so we don't wait forever if travel is huge (max delay 3x timer?) or negative?
            // If travelTime > ghostTimer, timeAlreadyElapsed is negative, so we wait longer than usual. Correct.

            Globals.roomStartTime = Date.now() - timeAlreadyElapsed;
            log("Globals.roomStartTime overridden by Ghost Logic: " + Globals.roomStartTime);

            // Set Ghost Entry Point (The door we just came through)
            // Player is currently AT the door (spawnPlayer just ran)
            Globals.ghostEntry = {
                x: Globals.player.x,
                y: Globals.player.y,
                vx: dx * 2, // Move in the same direction player entered
                vy: dy * 2
            };
        } else {
            Globals.ghostEntry = null;
        }

        emit(EVENTS.ROOM_ENTERED, { x: Globals.player.roomX, y: Globals.player.roomY, room: Globals.roomData, firstVisit });

        const keyUsedForRoom = keyWasUsedForThisRoom; // Apply key usage penalty to next room

        // Immediate Room Bonus if key used (First visit only)
        if (keyUsedForRoom && !Globals.levelMap[nextCoord].bonusAwarded) {
            // game.json rewards.key, scaled by the room's hardness and its own keyBonus multiplier
            const keyTable = Globals.gameData.rewards?.key || Globals.gameData.bonuses?.key;
            if (keyTable) {
                const dropped = spawnRoomRewards(keyBonusDrops(keyTable, Globals.roomData)); // Try to spawn rewards

                if (dropped) {
                    Globals.levelMap[nextCoord].bonusAwarded = true; // Mark bonus as awarded
                    showBanner("KEY BONUS!");
                    emit(EVENTS.BONUS, { kind: 'key' });
                }
            }
        }

        // If you enter a room through a door, it must be open (unlocked)
        if (Globals.roomData.doors && !lost) {
            const entryDoor = dx === 1 ? "left" : (dx === -1 ? "right" : (dy === 1 ? "top" : "bottom"));
            if (Globals.roomData.doors[entryDoor]) {
                Globals.roomData.doors[entryDoor].locked = 0;
                // Force active so the door exists (fixes Boss Room issue where defaults are 0)
                Globals.roomData.doors[entryDoor].active = 1;
                Globals.roomData.doors[entryDoor].hidden = false;
            }
        }
        if (Globals.roomData.isBoss && !nextEntry.cleared) {
            Globals.bossIntroEndTime = Date.now() + 2000;
        }

        // --- GOLDEN PATH BONUS ---
        // Verify player actually completed the golden path, not just entered a boss room without failing
        if (Globals.roomData.isBoss && !Globals.goldenPathFailed && !nextEntry.goldenBonusAwarded && Globals.goldenPathIndex >= Globals.goldenPath.length - 1) {
            nextEntry.goldenBonusAwarded = true;
            log("GOLDEN PATH BONUS AWARDED!");
            let perfectEl = document.getElementById('perfect');

            perfectEl.innerText = "GOLDEN PATH BONUS!";
            perfectEl.style.color = "gold";
            perfectEl.style.display = 'block';
            perfectEl.style.animation = 'none';
            perfectEl.offsetHeight; /* trigger reflow */
            perfectEl.style.animation = null;

            // Reward
            Globals.player.inventory.bombs += Globals.gameData.rewards.goldenpath.bombs;
            Globals.player.inventory.keys += Globals.gameData.rewards.goldenpath.keys;
            Globals.player.hp = Math.min(Globals.player.hp + Globals.gameData.rewards.goldenpath.health, 10); // Heal

            setTimeout(() => {
                perfectEl.style.display = 'none';
                perfectEl.style.color = '#e74c3c'; // Reset
            }, 4000);
        }

        if (!nextEntry.cleared) {
            spawnEnemies();
            relocateOutOfObstacles(Globals.enemies);
            setAutoSpeedGoal(Globals.roomData, Globals.enemies);
        } else {
            Globals.enemies = [];
        }

        // The ghost only follows into empty rooms (the trophies don't count as enemies)
        const occupied = rushPending(Globals.roomData) || Globals.enemies.some(en => !en.isDead && en.type !== 'ghost' && en.type !== 'ghost_trophy');
        if (Globals.ghostEntry && occupied && !isChase()) {
            log("The Ghost stays behind: there are enemies in here.");
            Globals.ghostEntry = null;
            Globals.roomStartTime = Globals.roomFreezeUntil; // back to the normal ghost timer
        }
        updateUI();
        renderDebugForm(); // Refresh form for new room
    } else {
        console.error("Critical: Room not found in levelMap at", nextCoord);
        // Fallback: stay in current room but reset coords
        Globals.player.roomX -= dx;
        Globals.player.roomY -= dy;
    }
}

export function updateRoomTransitions(doors, roomLocked) {
    // --- 8. ROOM TRANSITIONS ---
    const t = 50;
    // Check if we are in a Trophy Room or Secret Room (Force Unlock logic for exiting)
    const isSecretExit = (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy' || Globals.roomData.isSecret);
    const triggerDist = t;

    // PREVENT INSTANT BACK-TRANSITION
    // Wait for 500ms after room start before allowing another transition
    // EXCEPTION: Secret Exits can be exited immediately
    // (roomStartTime alone won't do: it is the ghost's timer, held at "now" while there are enemies alive,
    // which kept doors shut that were open: bombed ones, and refilled maze rooms)
    const openedAt = Math.min(Globals.roomStartTime, Globals.roomFreezeUntil || 0);
    if (!isSecretExit && Date.now() - openedAt < 500) return;

    // Constraint for center alignment
    const doorW = DOOR_REACH;
    const shrink = Globals.roomShrinkSize || 0;

    // Unified Door Handler
    const attemptDoor = (door, dx, dy) => {
        // 1. Basic Validity & Visibility Check
        if (!door || !door.active || door.hidden) return;

        // 2. Position Check
        let inRange = false;
        if (dx === -1) { // Left
            const doorY = door.y !== undefined ? door.y : Globals.canvas.height / 2;
            inRange = (Globals.player.x < triggerDist + shrink) && (Math.abs(Globals.player.y - doorY) < doorW);
        } else if (dx === 1) { // Right
            const doorY = door.y !== undefined ? door.y : Globals.canvas.height / 2;
            inRange = (Globals.player.x > Globals.canvas.width - triggerDist - shrink) && (Math.abs(Globals.player.y - doorY) < doorW);
        } else if (dy === -1) { // Top
            const doorX = door.x !== undefined ? door.x : Globals.canvas.width / 2;
            inRange = (Globals.player.y < triggerDist + shrink) && (Math.abs(Globals.player.x - doorX) < doorW);
        } else if (dy === 1) { // Bottom
            const doorX = door.x !== undefined ? door.x : Globals.canvas.width / 2;
            inRange = (Globals.player.y > Globals.canvas.height - triggerDist - shrink) && (Math.abs(Globals.player.x - doorX) < doorW);
        }

        if (!inRange) return;

        // 3. Input Check (Directional)
        // (more than a nudge: in a turned room a key can point a little way towards the next wall too)
        const hasKeyInput = [moveVector(), aimVector()].some(([x, y]) => x * dx + y * dy > 0.35);

        if (!hasKeyInput) return;

        // 4. Lock & Access Logic
        // Force conversion to number, default to 0
        let lockVal = parseInt(door.locked, 10);
        if (isNaN(lockVal)) lockVal = 0;

        //console.log(`Door Check: ${dx},${dy} | Locked: ${door.locked} | Parsed: ${lockVal}`);

        let allowed = false;
        let promptY = Globals.player.y - 60;
        let promptX = Globals.player.x;

        // Adjust for edges so text doesn't overlap boundary
        if (dy === -1) promptY = shrink + 57; // Top door -> just below the player, above the trophy room's header
        if (dx === -1) promptX = Globals.player.x + 120; // Left door -> shift text right
        if (dx === 1) promptX = Globals.player.x - 120; // Right door -> shift text left

        // STRICT HIERARCHY: Specific Locks override generic "Unlocked" status
        if (lockVal === 2) { // Home Key
            if (Globals.player.inventory.houseKey) {
                // Interaction Required
                spawnFloatingText(promptX, promptY, "Press SPACE to open Home Room", "#fff", 2);

            } else {
                spawnFloatingText(promptX, promptY, "No House Key!", "#ff0000", 2);
            }
        } else if (lockVal === 3) { // Matrix Key
            if (Globals.player.inventory.matrixKey) {
                spawnFloatingText(promptX, promptY, "Press SPACE to open Matrix Room", "#fff", 2);


            } else {
                spawnFloatingText(promptX, promptY, "No Matrix Key!", "#ff0000", 2);
            }
        } else if (lockVal === 1) { // Standard Key
            // Interaction Required (Unified Logic)
            if (Globals.player.inventory.keys > 0) {
                log("Press SPACE to open door");
                spawnFloatingText(promptX, promptY, "Press SPACE", "#fff", 2);


            } else if (door.forcedOpen || isSecretExit) {
                // Allow passing through standard locked door if it's forced open or we are exiting secret room
                allowed = true;
            } else {
                spawnFloatingText(promptX, promptY, "Key Required!", "#ff0000", 2);
                emit(EVENTS.KEY_NEEDED);
            }
        } else {

            allowed = true;

        }

        // 5. Execution
        if (!allowed) {
            return;
        }

        // Room Locked Check (Combat Lock)
        // If the door is ALLOWED (unlocked/key used), we still check if the ROOM itself prevents exit.
        // Exception: Secret Exits and Forced Open doors bypass Combat Lock.
        if (roomLocked && !door.forcedOpen && !isSecretExit) {
            // implicit block by enemies
            return;
        }

        changeRoom(dx, dy);
    };

    attemptDoor(doors.left, -1, 0);
    attemptDoor(doors.right, 1, 0);
    attemptDoor(doors.top, 0, -1);
    attemptDoor(doors.bottom, 0, 1);
}

// Are the doors shut? On a ghost chase level they never are, so you can run past a fight. Nor are they in
// a maze room that filled up again after a wrong turn.
export function isRoomLocked() {
    if (Globals.roomData.refilled && !Globals.enemies.some(en => en.type === 'ghost' && en.locksRoom && !en.isDead)) return false;
    return isUnbeaten() && (!isChase() || !!Globals.roomData.isBoss);
}

// Is there still something to fight in here?
function isUnbeaten() {
    // Trophy Rooms are NEVER locked, regardless of enemies (trophies) inside
    // Add logging to verify this is called
    if (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy' || Globals.roomData.isSecret) {
        return false;
    }

    if (rushPending(Globals.roomData)) return true; // more waves to come
    if (puzzlePending(Globals.roomData)) return true; // a puzzle still to do (Puzzles.js)

    const aliveEnemies = Globals.enemies.filter(en => !en.isDead && !en.indestructible);

    // 1. Any normal enemy -> LOCK
    const nonGhostEnemies = aliveEnemies.filter(en => en.type !== 'ghost' && en.type !== 'ghost_trophy');
    if (nonGhostEnemies.length > 0) return true;

    // 2. Ghost enemy -> LOCK only if it has triggered the lock
    const ghost = aliveEnemies.find(en => en.type === 'ghost');
    if (ghost && ghost.locksRoom) return true;

    return false;
}

Globals.isRoomLocked = isRoomLocked;

export function updateRoomLock() {
    updateRush();

    // --- 2. ROOM & LOCK STATUS ---
    const roomLocked = isUnbeaten();

    // --- GHOST MUSIC LOGIC ---
    // If not already detected, check if ghost is trapping player
    const activeGhost = Globals.enemies.find(en => en.type === 'ghost');
    const isGhostTrap = activeGhost && activeGhost.locksRoom;

    if (isGhostTrap && !Globals.ghostTrapActive) {
        // Trap Started - FORCE PLAY GHOST MUSIC (Override mute/lock)
        if (introMusic) {
            // Store previous state (was it playing Tron?)
            if (Globals.wasMusicPlayingBeforeGhost === undefined) Globals.wasMusicPlayingBeforeGhost = !introMusic.paused;

            log("GHOST TRAP: Switching to Ghost Music and FORCING Play. Previous:", Globals.wasMusicPlayingBeforeGhost);
            introMusic.src = Globals.gameData.ghostMusic || 'assets/music/ghost.mp3';
            introMusic.volume = 0.4; // Force Volume Up (Override mute)
            // Force Play
            introMusic.play().then(() => log("Ghost Music Started")).catch((e) => { console.error("Ghost Music Force Play Failed:", e); });
            Globals.ghostTrapActive = true;
        }
    } else if (!isGhostTrap && Globals.ghostTrapActive) {
        // Trap Ended - Revert to Tron and Previous State
        if (introMusic) {
            let revertSrc = Globals.gameData.introMusic;
            // Check for level override (merged into gameData.music as string?)
            if (typeof Globals.gameData.music === 'string') {
                revertSrc = Globals.gameData.music;
            }
            introMusic.src = revertSrc;
            if (Globals.wasMusicPlayingBeforeGhost) {
                introMusic.play().catch(() => { });
            } else {
                introMusic.pause(); // Return to silence if it was silenced
            }
            Globals.ghostTrapActive = false;
            Globals.wasMusicPlayingBeforeGhost = undefined;
        }
    }
    const doors = Globals.roomData.doors || {};

    // Check if we expect enemies but none are present (meaning spawn failed or hasn't happened yet)
    // This handles the instant-clear racing condition on room entry
    const expectsEnemies = Globals.roomData.enemies && Globals.roomData.enemies.length > 0;
    const hasEnemiesList = Globals.enemies && Globals.enemies.length > 0;

    // Auto-fix Dead-on-Arrival Bug (Speedy Bonus Exploit Fix)
    // If room just started (< 1000ms after freeze ends) and all enemies are dead but shouldn't be
    const timeSinceFreeze = Date.now() - (Globals.roomFreezeUntil || 0);
    // Use a negative buffer because freezeUntil might be in future slightly or just passed
    // We care if we are within the first second of gameplay.
    const isEarlyGame = timeSinceFreeze > -1500 && timeSinceFreeze < 1000;

    if (!roomLocked && expectsEnemies && hasEnemiesList && !Globals.roomData.cleared && isEarlyGame) {
        // Check if all spawned enemies are dead (which is impossible for player to do instantly)
        const allDead = Globals.enemies.every(en => en.isDead || en.hp <= 0);

        if (allDead) {
            Globals.enemies.forEach(en => {
                if (en.isDead || en.hp <= 0) {
                    en.isDead = false;
                    en.hp = Math.max(en.maxHp || 1, 1);
                    if (en.baseStats) {
                        if (!en.baseStats.hp || en.baseStats.hp <= 0) en.baseStats.hp = en.hp;
                    } else {
                        en.baseStats = { hp: en.hp, speed: en.speed || 1, damage: en.damage || 1 };
                    }
                    en.deathTimer = undefined; // Reset despawn timer
                }
            });
            // Force roomLocked to true for this frame so we don't clear
            // But relies on isRoomLocked() next frame which will be true (since we revived them)
            return;
        }
    }

    if (expectsEnemies && !hasEnemiesList && !Globals.roomData.cleared && !Globals.roomData._escaped) {
        // Room expects enemies, but none found in list. 
        // Do not clear. Wait for spawnEnemies() to populate list.
        return;
    }

    if (!roomLocked && !Globals.roomData.cleared) {
        // Prevent clearing room instantly during freeze/spawn time
        // This stops "Speedy Bonus" from triggering before enemies even spawn
        if (Globals.roomFreezeUntil && Date.now() < Globals.roomFreezeUntil) return;

        Globals.roomData.cleared = true;
        Globals.roomData.refilled = false; // a maze room that filled up again is beaten again (Maze.js)
        emit(EVENTS.ROOM_CLEARED, { x: Globals.player.roomX, y: Globals.player.roomY, room: Globals.roomData });
        const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`; // Fixed space typo
        if (Globals.visitedRooms[currentCoord]) Globals.visitedRooms[currentCoord].cleared = true;

        pacifistStreak(); // (the one thing an escape feeds)
        // Got out by the lock switch (Escape.js): once the doors open the room's drops come down as if you'd
        // cleared it (a pacifist still has to find tools somewhere; Pip's room puts down the peashooter and a
        // bomb). That's all: no bonuses, no red shards, and the other streaks neither grow nor break.
        if (Globals.roomData._escaped) {
            const drops = roomClearDrops(Globals.roomData);
            if (drops) spawnRoomRewards(drops);
            pacifistGun();
            return;
        }

        // Trigger Room Rewards
        // Room's own "item" table, or the game's table for its hardness
        const clearDrops = roomClearDrops(Globals.roomData);
        if (clearDrops) {
            spawnRoomRewards(clearDrops);
        }
        mazeHealthDrop(); // a maze leans towards hearts (Maze.js)

        // A chance at red shards for beating a twist room, or a challenge or mini boss room
        const ownTwist = Globals.roomData.modifier && Globals.roomData.modifier !== Globals.roomData.ghostModifier;
        if (ownTwist) maybeRedShards('beatTwist');
        if (['challenge', 'miniboss'].includes(Globals.roomData._type)) maybeRedShards('beatSpecial');

        // --- SPEEDY BONUS ---
        // Calculate Time Taken using STABLE timer (Globals.roomNativeStart)
        // Subtract freeze duration to be fair (only gameplay time counts)
        const freezeEnd = Globals.roomFreezeUntil || Globals.roomNativeStart || 0;
        const timeTakenMs = Date.now() - freezeEnd; // Time since freeze ended

        // Require minimum time to disqualify glitches (e.g. 100ms)
        const isGlitch = timeTakenMs < 100;
        const speedyLimitMs = speedGoalFor(Globals.roomData);
        log(`Room Cleared! TimeTaken: ${timeTakenMs}ms, Limit: ${speedyLimitMs}ms (Start: ${freezeEnd}, Now: ${Date.now()})`);

        // The speedy timer stops here: the HUD shows the time this room was cleared in
        Globals.roomData._clearMs = timeTakenMs;

        // Fix: check timeTakenMs > 100 to avoid glitch "instant clears"
        // Only once you've unlocked the speedy timer (a HUD piece): no timer, no speedy bonus
        if (speedyOn() && speedyLimitMs > 0 && timeTakenMs > 100 && timeTakenMs <= speedyLimitMs) {
            log("SPEEDY BONUS AWARDED!");
            Globals.speedyBonusCount++;
            Globals.speedyBonusSessionCount++;
            Globals.roomData._speedy = true;
            const record = logSpeedyRecord(timeTakenMs, Globals.roomData);
            speedyEffect(timeTakenMs, record);
            if (Globals.gameData.rewards) spawnRoomRewards(bonusDrops('speedy', Globals.roomData));
            emit(EVENTS.BONUS, { kind: 'speedy' }); // the Keeper hands it over (Narrator.js)
            maybeRedShards('bonus'); // and a chance at red shards
        } else {
            log("Speedy Bonus Missed (or disabled).");
        }

        // --- PERFECT BONUS (STREAK) ---
        // Check if no damage taken in this room AND room had enemies
        const hasCombat = enemyEntries(Globals.roomData).some(e => (e.count ?? 1) > 0);

        // Accuracy Check: No Missed Shots (hits >= bullets)
        // Note: Using >= to allow for piercing/explosions counting > 100% which is fine.
        const perfectAccuracy = (Globals.hitsInRoom >= Globals.bulletsInRoom);

        // --- PERFECT STREAK ---
        // Each streak remembers the hardness of the rooms in it; its bonus is sized by their average
        const streakRooms = Globals.streakHardness || (Globals.streakHardness = { perfect: [], noDamage: [], shooter: [] });
        const roomH = roomHardness(Globals.roomData);
        if (!Globals.player.tookDamageInRoom && hasCombat && perfectAccuracy) {
            Globals.perfectRoomCount++;
            Globals.perfectRoomSessionCount++;
            Globals.perfectStreak++;
            streakRooms.perfect.push(roomH);
            if (streakRooms.perfect.length > 100) streakRooms.perfect.shift();
            const goal = Globals.gameData.perfectGoal || 3;

            if (Globals.perfectStreak >= goal) {
                if (Globals.gameData.rewards) {
                    const dropped = spawnRoomRewards(bonusDrops('perfect', { hardness: streakHardness(streakRooms.perfect, Globals.perfectStreak) }));
                    if (dropped) {
                        maybeRedShards('bonus'); // and a chance at red shards
                        spawnFloatingText(Globals.player.x, Globals.player.y - 80, "PERFECT BONUS!", "#9b59b6");
                        emit(EVENTS.BONUS, { kind: 'perfect' });
                        Globals.perfectStreak = 0;
                    }
                }
            }
        } else if (Globals.player.tookDamageInRoom || (hasCombat && !perfectAccuracy)) {
            Globals.perfectStreak = 0; // Reset streak if hit OR missed a shot
        }

        // --- NO DAMAGE STREAK ---
        if (!Globals.player.tookDamageInRoom && hasCombat) {
            Globals.noDamageStreak++;
            streakRooms.noDamage.push(roomH);
            if (streakRooms.noDamage.length > 100) streakRooms.noDamage.shift();
            const goal = Globals.gameData.noDamageGoal || 3;
            if (Globals.noDamageStreak >= goal) {
                if (Globals.gameData.rewards) {
                    const dropped = spawnRoomRewards(bonusDrops('noDamage', { hardness: streakHardness(streakRooms.noDamage, Globals.noDamageStreak) }));
                    if (dropped) {
                        maybeRedShards('bonus'); // and a chance at red shards
                        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "NO DAMAGE BONUS!", "#e74c3c");
                        emit(EVENTS.BONUS, { kind: 'noDamage' });
                        Globals.noDamageStreak = 0;
                    }
                }
            }
        } else if (Globals.player.tookDamageInRoom) {
            Globals.noDamageStreak = 0;
        }

        // --- SHOOTER STREAK ---
        if (perfectAccuracy && hasCombat) {
            Globals.shooterStreak++;
            streakRooms.shooter.push(roomH);
            if (streakRooms.shooter.length > 100) streakRooms.shooter.shift();
            const goal = Globals.gameData.shooterGoal || 3;
            if (Globals.shooterStreak >= goal) {
                if (Globals.gameData.rewards) {
                    const dropped = spawnRoomRewards(bonusDrops('shooter', { hardness: streakHardness(streakRooms.shooter, Globals.shooterStreak) }));
                    if (dropped) {
                        maybeRedShards('bonus'); // and a chance at red shards
                        spawnFloatingText(Globals.player.x, Globals.player.y - 60, "SHARP SHOOTER!", "#f39c12");
                        emit(EVENTS.BONUS, { kind: 'shooter' });
                        Globals.shooterStreak = 0;
                    }
                }
            }
        } else if (hasCombat && !perfectAccuracy) {
            Globals.shooterStreak = 0;
        }
    }
}

// --- PACIFIST STREAK (Chris, 20 Dec) ---
// A locked room (enemies, a rush, a boss) left without killing anything: you got out by the lock switch, or the
// shooting gallery let you go without a gun. Each one counts 1, and a kill anywhere resets it. Rooms with nothing
// to fight don't count either way. Paid like the others: by the average hardness of the rooms in it.
// A whole run without killing anything, out of the last boss's room by the lock switch: the Keeper puts down
// the pacifier, a gun that does nothing, and it is unlocked for good (on the unlock screen at the portal)
export const PACIFIER = 'rewards/items/guns/player/pacifier.json';
export const PACIFIER_BOMB = 'rewards/items/bombs/pacifier.json';
export async function pacifistGun(room = Globals.roomData) {
    if (!room?.completedItMate || Save.str(KEYS.RUN_KILLED) === 'true' || room._pacifierGiven) return null;
    room._pacifierGiven = true;
    // The pacifier, and the pacifier bomb beside it
    const w = room.width || Globals.canvas.width, h = room.height || Globals.canvas.height;
    const put = async (location, dx) => {
        const data = await (await fetch('json/' + location)).json();
        data.location = location;
        const item = {
            x: w / 2 + dx, y: h / 2 + 130, data, // (below the middle: clear of the portal)
            roomX: Globals.player.roomX, roomY: Globals.player.roomY,
            vx: 0, vy: 0, solid: true, moveable: true, friction: 0.9, size: 15,
            floatOffset: Math.random() * 100
        };
        Globals.groundItems.push(item);
        return item;
    };
    try {
        const item = await put(PACIFIER, -60);
        await put(PACIFIER_BOMB, 60);
        Globals.foundUnlocks = [...new Set([...(Globals.foundUnlocks || []), 'guns/player/pacifier', 'bombs/pacifier'])];
        emit(EVENTS.PACIFIER_GIVEN, {});
        return item;
    } catch (e) { console.warn('No pacifier', e); return null; }
}

function pacifistStreak() {
    const room = Globals.roomData;
    const fight = enemyEntries(room).some(e => (e.count ?? 1) > 0) || !!room.isBoss || !!room._rush;
    const gallery = !!room._pz?.pacifistAt && room._pz.solved;
    if (!(fight || gallery)) return;
    if ((Globals.killsInRoom || 0) > 0) { Globals.pacifistStreak = 0; return; }
    const streakRooms = Globals.streakHardness || (Globals.streakHardness = { perfect: [], noDamage: [], shooter: [] });
    const list = streakRooms.pacifist || (streakRooms.pacifist = []);
    Globals.pacifistStreak = (Globals.pacifistStreak || 0) + 1;
    list.push(roomHardness(room));
    if (list.length > 100) list.shift();
    if (Globals.pacifistStreak < (Globals.gameData.pacifistGoal || 3) || !Globals.gameData.rewards) return;
    const dropped = spawnRoomRewards(bonusDrops('pacifist', { hardness: streakHardness(list, Globals.pacifistStreak) }));
    if (!dropped) return;
    maybeRedShards('bonus');
    spawnFloatingText(Globals.player.x, Globals.player.y - 100, "PACIFIST BONUS!", "#7fd1b9");
    emit(EVENTS.BONUS, { kind: 'pacifist' });
    Globals.pacifistStreak = 0;
}

// Helper to show/hide the big text
export function triggerPerfectText() {
    Globals.elements.perfect.style.display = 'block';
    Globals.elements.perfect.style.animation = 'none';
    Globals.elements.perfect.offsetHeight;
    Globals.elements.perfect.style.animation = null;
    setTimeout(() => Globals.elements.perfect.style.display = 'none', 2000);
}

// Beat the speedy timer: a blue burst round the player, a chime, and the time (a new record says so)
function speedyEffect(ms, record) {
    const { x, y } = Globals.player;
    const time = (ms / 1000).toFixed(2) + 's';
    for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2, v = 4 + Math.random() * 5;
        Globals.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, maxLife: 0.7, size: 3 + Math.random() * 3, color: i % 2 ? '#3498db' : '#9be7ff' });
    }
    if (SFX.speedy) SFX.speedy();
    showBanner(record ? 'NEW RECORD!' : 'SPEEDY!');
    spawnFloatingText(x, y - 40, `SPEEDY ${time}${record ? ' RECORD!' : ''}`, record ? '#f1c40f' : '#3498db');
}
