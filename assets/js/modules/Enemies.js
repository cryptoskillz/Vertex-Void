// Enemies.js - Enemies: spawning, enemy config, the enemy update/draw loop and the ghost.
// Moved out of Entities.js unchanged (Dec 2026).
import { drawSides, glassesOn } from './Glasses.js';
import { Globals } from './Globals.js';
import { emit, EVENTS } from './Events.js';
import { log, showBanner, spawnFloatingText, triggerSpeech, sayLine } from './Utils.js';
import { SFX } from './Audio.js';
import { generateLore } from './Utils.js';
import { STATES, BOUNDARY } from './Constants.js';
import { drawBigger } from './Viewport.js';
import { updateGameStats } from './UI.js';
import { playerHit } from './Entities.js';
import { spawnUnlockItem, spawnRoomRewards, spawnCurrencyShard, calculateShardDrop } from './Pickups.js';
import { spawnBullet, spawnBulletShards } from './Weapons.js';
import { inTrophyRoom, trophyCollection, layoutTrophyGrid, maxKillsFor, wantedPosterShown } from './Trophies.js';
import { isBlocked as obstacleBlocks, avoidance as obstacleAvoidance, isBoxy, relocateOutOfObstacles } from './Obstacles.js';
import { rushWaves, rushPending } from './RushWaves.js';
import { isSqueezing } from './ModifierEffects.js';
import { rollGhostModifier } from './RoomModifiers.js';
import { isChase, chaseSpeed } from './Chase.js';
import { assemble, updateTransformers } from './Transformer.js';
import { toughen } from './Permanence.js';
import { updateBosses, isHolding, isStunned, familyLeft } from './Bosses.js';
import { holdsPortal } from './RushFinale.js';
import { puzzlePending } from './Puzzles.js';
import { bringRunaways } from './Escape.js';

// Your shots' freeze: the most the chance can be, the longest a freeze lasts, and how long a thawed enemy
// can't be frozen again
export const FREEZE_CAP = 0.25;
const FREEZE_MAX_MS = 1500;
const FREEZE_REST_MS = 1500;

// Functions will be appended below

// Debug Spawn Helper
// A bubble popping: a few droplets and a soft pop. Nobody is hurt or pushed
export function popBubble(b, en = null) {
    if (en) en.heartUntil = Math.max(en.heartUntil || 0, Date.now() + 1000); // a little heart, briefly
    SFX.pop?.();
    for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2;
        Globals.particles.push({ x: b.x, y: b.y, vx: Math.cos(a) * 2, vy: Math.sin(a) * 2, life: 0.4, maxLife: 0.4, size: 2, color: 'rgba(220,245,255,0.9)' });
    }
}

export function spawnEnemyAt(type, x, y, overrides = {}) {
    if (!Globals.gameData.enemyConfig) return;

    const group = {
        type: "enemy",
        variant: type,
        x: x,
        y: y
    };

    // Apply Config & Defaults
    const inst = {
        type: 'enemy',
        x: x, y: y,
        roomX: Globals.player.roomX,
        roomY: Globals.player.roomY
    };

    applyEnemyConfig(inst, group);

    // Ensure Critical Stats
    inst.hp = overrides.hp || inst.hp || 10;
    inst.maxHp = inst.hp;
    inst.size = overrides.size || inst.size || 25;
    inst.color = overrides.color || inst.color || '#e74c3c';
    inst.speed = overrides.speed || inst.speed || 1;
    inst.damage = inst.damage || 1;
    inst.vx = (Math.random() - 0.5) * inst.speed;
    inst.vy = (Math.random() - 0.5) * inst.speed;
    inst.pushback = { x: 0, y: 0 };
    inst.isDead = false;
    inst.flashTime = 0;

    // Shape Override
    if (overrides.shape) inst.shape = overrides.shape;

    // MoveType Override (Static)
    if (overrides.moveType) {
        inst.moveType = overrides.moveType;
        if (inst.moveType === 'static') {
            inst.speed = 0;
            inst.vx = 0;
            inst.vy = 0;
        }
    }

    // Assign ID
    inst.id = Math.random().toString(36).substr(2, 9);

    Globals.enemies.push(inst);
    log("Debug Spawned Enemy:", type, "at", Math.round(x), Math.round(y));
}

export function applyEnemyConfig(inst, group) {
    const config = Globals.gameData.enemyConfig || {
        variants: ['speedy', 'small', 'large', 'massive', 'gunner', 'turret', 'medium'],
        shapes: ['circle', 'square', 'triangle', 'hexagon', 'diamond', 'star'],
        colors: ['#e74c3c', '#3498db', '#2ecc71', '#f1c40f', '#9b59b6', '#e67e22', '#1abc9c', '#34495e'],
        variantStats: {},
        modeStats: {}
    };

    // 0. Rooms grew to 1280x720, so enemies cover ground a little faster (enemyConfig "speedScale")
    if (config.speedScale && inst.speed) inst.speed *= config.speedScale;

    // 1. Randomise Variant
    if (group.randomise || group.randomiseVariant) {
        group.variant = config.variants[Math.floor(Math.random() * config.variants.length)];
    }

    // 1b. Randomise Shape
    if (group.randomiseShape) {
        inst.shape = config.shapes[Math.floor(Math.random() * config.shapes.length)];
    }

    // 1c. Randomise Colour
    if (group.randomiseColour) {
        inst.color = config.colors[Math.floor(Math.random() * config.colors.length)];
    }

    // 2. Apply Variant Stats
    inst.variant = group.variant;
    const stats = config.variantStats[group.variant];
    if (stats) {
        if (stats.size) inst.size = (inst.size || 25) * stats.size;
        if (stats.speed) inst.speed = (inst.speed || 1) * stats.speed;
        if (stats.hp) inst.hp = Math.max(1, (inst.hp || 10) * stats.hp);
        if (stats.damage) inst.damage = (inst.damage || 1) * stats.damage;
        if (stats.gun) inst.gun = stats.gun;

        // Special case for turret moveType
        if (group.variant === 'turret' && stats.moveType === 'static') {
            if (!group.moveType) group.moveType = {};
            if (!group.moveType.type) group.moveType.type = 'static';

            // Fix: Apply to instance immediately
            inst.moveType = 'static';
        }
    }

    // Apply moveType if present in group (explicit logic)
    if (group.moveType) {
        if (group.moveType.type) inst.moveType = group.moveType.type;
        else {
            // Only a place to start: it keeps its own way of moving (Pip still runs in the boss rush)
            const own = inst.moveType;
            inst.moveType = { ...(own && typeof own === 'object' ? own : own ? { type: own } : {}), ...group.moveType };
        }
    }

    // 2b. Special Case for Turret Object Schema (New)
    if (group.turret && group.turret.active) {
        if (!inst.moveType) inst.moveType = {};
        // Ensure it's an object if it was a string
        if (typeof inst.moveType !== 'object') inst.moveType = { type: inst.moveType || 'static' };

        inst.moveType.type = 'static';
        inst.moveType.x = group.turret.x;
        inst.moveType.y = group.turret.y;

        // Force static properties
        inst.speed = 0;

        // Ensure it has a gun if not already assigned (by variant)
        if (!inst.gun) {
            const defaults = Globals.gameData.enemyConfig?.turretDefaults;
            inst.gun = defaults?.gun || "json/rewards/items/guns/enemy/peashooter.json";
        }
    }

    // 3. Apply Shape (Only if NOT randomised)
    if (group.shape && !group.randomiseShape) {
        inst.shape = group.shape;
    }

    // Capture Base Stats (After Variant, Before Mode)
    if (!inst.baseStats) {
        inst.baseStats = {
            speed: inst.speed,
            hp: inst.hp,
            damage: inst.damage,
            color: inst.color,
            size: inst.size
        };
    }

    // 4. Apply Mode (Angry)
    // ALWAYS ANGRY OVERRIDE
    if (group.alwaysAngry || inst.alwaysAngry) {
        group.mode = 'angry';
        inst.alwaysAngry = true;
    }

    inst.mode = group.mode || 'normal'; // Store mode for rendering
    if (group.mode === 'angry') {
        const angryStats = config.modeStats.angry;
        if (angryStats) {
            if (angryStats.hp) inst.hp = (inst.hp || 10) * angryStats.hp;
            if (angryStats.damage) inst.damage = (inst.damage || 1) * angryStats.damage;

            // Special handling for speedy variant speed in angry mode
            if (group.variant === 'speedy' && angryStats.speedySpeed) {
                inst.speed = (inst.speed || 1) * angryStats.speedySpeed;
            } else if (angryStats.speed) {
                inst.speed = (inst.speed || 1) * angryStats.speed;
            }

            if (angryStats.color) inst.color = angryStats.color;

            // Angry Timer
            if (inst.alwaysAngry) {
                inst.angryUntil = Infinity;
            } else {
                const duration = inst.angryTime || angryStats.angryTime;
                if (duration) {
                    inst.angryUntil = Date.now() + duration;
                }
            }
        }
    }

    // 5. Apply Modifiers (Overrides)
    if (group.modifiers) {
        Object.assign(inst, group.modifiers);
        // (these are what it goes back to when it stops being angry)
        Object.keys(inst.baseStats).forEach(k => { if (group.modifiers[k] !== undefined) inst.baseStats[k] = group.modifiers[k]; });
    }
}

// Spawn one entry of a room's "enemies" list (count copies of it). Returns the new enemies.
export function spawnGroup(group, freezeUntil) {
    const spawned = [];
    const template = Globals.enemyTemplates[group.type];
    log(`Looking for enemy type: ${group.type}, found: ${!!template}`);
    if (template) {
        for (let i = 0; i < (group.count ?? 1); i++) {
            const inst = JSON.parse(JSON.stringify(template));
            inst.templateId = group.type; // Store ID for persistence lookup

            // NEW: Apply Variants, Modes, and Modifiers
            applyEnemyConfig(inst, group);

            // ASSIGN LORE
            if (Globals.loreData) {
                inst.lore = inst.spawner ? { displayName: inst.name } : generateLore(inst);
            }

            // MERGE moveType from Room Config (Override)
            if (group.moveType) {
                inst.moveType = { ...(inst.moveType || {}), ...group.moveType };
            }

            // Allow top-level spawn overrides (x, y) from room.json
            if (group.x !== undefined) {
                inst.moveType = inst.moveType || {};
                inst.moveType.x = group.x;
            }
            if (group.y !== undefined) {
                inst.moveType = inst.moveType || {};
                inst.moveType.y = group.y;
            }

            // Indestructible Check
            if (inst.hp === 0) {
                inst.indestructible = true;
                inst.hp = 9999; // Set high HP just in case, though we rely on the flag
            }

            // Determine Spawn Position
            // User Rule: Use specified X/Y "unless its 0,0 then it will be ignored"
            // We check inst.moveType because we just merged it. 
            // Or specifically check the group override? User phrasing implies generic behavior.

            // Helper to check valid coord
            const mt = inst.moveType;
            let useFixed = false;
            let fixedX = 0;
            let fixedY = 0;

            if (mt && typeof mt === 'object') {
                if (mt.x !== undefined && mt.y !== undefined) {
                    // Rule 1: Ignore 0,0 (treat as unset/random)
                    // Rule 2: user requested "if movetype has x,y start it there" regardless of type
                    if (mt.x !== 0 || mt.y !== 0) {
                        useFixed = true;
                        fixedX = mt.x;
                        fixedY = mt.y;
                    }
                }
            }

            if (useFixed) {
                inst.x = Math.max(30, Math.min(fixedX, Globals.canvas.width - 30));
                inst.y = Math.max(30, Math.min(fixedY, Globals.canvas.height - 30));
            } else {
                inst.x = Globals.random() * (Globals.canvas.width - 60) + 30;
                inst.y = Globals.random() * (Globals.canvas.height - 60) + 30;

                // Guard against bosses spawning in absolute center (portal trap)
                if (inst.isBoss || inst.type === 'boss') {
                    const cx = Globals.canvas.width / 2;
                    const cy = Globals.canvas.height / 2;
                    if (Math.hypot(inst.x - cx, inst.y - cy) < 60) {
                        inst.y = Globals.canvas.height / 4; // Shift up
                    }
                }
            }
            inst.frozen = true;
            inst.freezeEnd = freezeUntil;
            inst.invulnerable = true;

            if (Globals.bossKilled) {
                inst.hp = (inst.hp || 1) * 2;
                inst.speed = (inst.speed || 1) * 2;
                inst.damage = (inst.damage || 1) * 2;
            }

            // Force Min HP
            if (!inst.hp || inst.hp <= 0) {
                console.warn("Enemy HP was 0/Null on Spawn. Forcing to 1. Original:", inst.hp, "Variant:", group.variant);
                inst.hp = 1;
                inst.maxHp = Math.max(inst.maxHp || 0, 1);
                // Ensure baseStats logic doesn't revert it
                if (inst.baseStats && inst.baseStats.hp <= 0) inst.baseStats.hp = 1;
            }

            Globals.enemies.push(inst);
            spawned.push(inst);
            log(`Spawned ${inst.type} (ID: ${group.type}). HP: ${inst.hp}, Index: ${i}`);
        }
    } else {
        console.warn(`Enemy template not found for: ${group.type}`);
    }
    return spawned;
}

export function spawnEnemies() {
    Globals.enemies = [];

    // TROPHY ROOM LOGIC
    const rData = Globals.roomData || {};

    if (rData.type === 'trophy' || rData._type === 'trophy') {
        const templates = Globals.enemyTemplates || {};
        const config = Globals.gameData.enemyConfig || {};
        const variants = config.variants || [];
        const colors = config.colors || [];
        const { total, killed, collected } = trophyCollection();
        Globals.trophyCounts = { killed, total };

        // One trophy per collected species, on a grid that keeps them and their labels apart
        const w = (Globals.canvas && Globals.canvas.width) || 800;
        const h = (Globals.canvas && Globals.canvas.height) || 600;
        const { cells, cellW, cellH } = layoutTrophyGrid(collected.length, w, h, { avoidPoster: wantedPosterShown() });
        const fontSize = Math.max(7, Math.min(11, Math.floor(cellW / 9)));
        // Labels: name and variant/shape above the body, kill count below. When the room is crowded the
        // name and variant share one line (the body shows the shape) so the bodies stay a readable size.
        const gap = 8; // clear space between one trophy's kill count and the next one's name
        const compact = (cellH - fontSize * 3 - 11 - gap) / 2 < 8;
        const lines = compact ? 2 : 3;

        collected.forEach((species, i) => {
            const tmpl = templates[species.templateKey] || { type: species.type, size: 25, color: '#95a5a6', speed: 1, hp: 1 };
            const en = JSON.parse(JSON.stringify(tmpl));
            en.id = `trophy_${i}`;

            if (species.kind === 'normal') {
                applyEnemyConfig(en, { variant: species.variant });
                en.shape = species.shape;
                const idx = variants.indexOf(species.variant);
                if (species.variant !== 'medium' && colors[idx]) en.color = colors[idx];
                en.displayInfo = compact ? `${species.name} ${species.variant}` : species.name;
                en.displayDetail = compact ? null : `${species.variant} ${species.shape}`;
            } else {
                en.displayInfo = species.kind === 'ghost' ? (tmpl.displayName || 'Ghost') : species.name;
                en.displayDetail = compact ? null : species.kind;
            }

            en.killCount = species.kills;
            en.maxKills = maxKillsFor(species.kind);
            en.trophyKind = species.kind;

            // Start in its cell of the grid
            en.x = en.homeX = cells[i].x;
            en.y = en.homeY = cells[i].y + (lines - 2) * fontSize / 2 + 1.5;
            en.labelFont = fontSize;
            en.labelWidth = cellW - 4;
            // Always the size you fought it at, however crowded it gets. (en.size has its variant's size in it already)
            en.size = en.size || 25;
            // Wander about from there, keeping clear of the header and the room's edges (see updateEnemies)
            en.topEdge = 106 + en.size + 6 + fontSize * (lines - 1);
            en.bottomEdge = h - (en.size + fontSize + 6);
            en.y = Math.max(en.topEdge, Math.min(en.bottomEdge, en.y));
            en.x = Math.max(BOUNDARY + en.size, Math.min(w - BOUNDARY - en.size, en.x));

            // A boss still shows off its attacks (takeDamage stops them hurting you in here). It never loses
            // health, so it has no phases and doesn't split. It brings nothing else along (Chris): no minions
            // (spawn pads, shield rings) and none of its effects on the room (twists, resizing, its box, the floor)
            ['phases', 'split', 'flees', 'spawner', 'ring', 'ring2', 'twister', 'sizes', 'box', 'boxDown', 'hazards'].forEach(k => delete en[k]);
            if (en.moves) en.act = { step: 'rest', t: -Math.random() * 3000 }; // not all at once
            if (en.poop) en.poopIn = 1000 + Math.random() * 2000;

            en.moveType = 'wander';
            en.hostile = false;
            en.gun = null;
            en.gunConfig = null;
            en.indestructible = true;
            en.hp = 9999;
            en.isStatDisplay = true;
            en.solid = false;

            // Always assign ghost_trophy type for maximum chattiness
            en.type = 'ghost_trophy';

            Globals.enemies.push(en);
        });
        // Shields, guns, arms and legs come too, just to look at
        assemble(Globals.enemies.slice()).forEach(limb => Object.assign(limb, { onShow: true, indestructible: true, hideHealth: true }));
        log("Trophy room:", killed, "of", total, "species collected");
        return; // Skip normal spawn
    }
    //add the invul timer to the freeze until so they invulnerable for the time in player json
    const freezeUntil = Date.now() + (Globals.gameData.enterRoomFreezeTime || Globals.player.invulTimer || 1000);

    // Only apply invulnerability if NOT in start room
    if (Globals.player.roomX !== 0 || Globals.player.roomY !== 0) {
        Globals.player.invulnUntil = freezeUntil;
    }

    // CHECK SAVED STATE (Persistence)
    const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`;
    // If we have specific saved enemies, restore them (PRECISE STATE)
    if (Globals.levelMap[currentCoord] && Globals.levelMap[currentCoord].savedEnemies) {
        log("Restoring saved enemies for this room...");
        Globals.levelMap[currentCoord].savedEnemies.forEach(saved => {
            const typeKey = saved.templateId || saved.type;
            const template = Globals.enemyTemplates[typeKey] || { hp: 1, speed: 1, size: 25 }; // fallback
            const inst = { ...JSON.parse(JSON.stringify(template)), ...saved.state };

            // Re-attach templateId for next save
            inst.templateId = typeKey;

            // Overwrite with saved state
            inst.x = saved.x;
            inst.y = saved.y;
            inst.hp = saved.hp;
            inst.maxHp = saved.maxHp || inst.hp; // Restore Max HP
            if (saved.moveType) inst.moveType = saved.moveType;
            if (saved.solid !== undefined) inst.solid = saved.solid;
            if (saved.indestructible !== undefined) inst.indestructible = saved.indestructible;
            if (saved.isMinion) { inst.isMinion = true; inst.minionOf = saved.minionOf; }
            if (saved.spawnerId) inst.spawnerId = saved.spawnerId;

            // Standard init
            inst.frozen = true;
            inst.freezeEnd = freezeUntil;
            // Restore invulnerability based on type/indestructible logic
            inst.invulnerable = inst.indestructible || false;

            // Force Min HP if restored dead or corrupted
            if (!inst.hp || inst.hp <= 0) {
                log("Restored enemy HP was 0/Null. Forcing to 1.");
                inst.hp = 1;
                inst.maxHp = Math.max(inst.maxHp || 0, 1);
                // Check and fix baseStats if they carried the corruption
                if (inst.baseStats && (inst.baseStats.hp <= 0)) inst.baseStats.hp = 1;
                else if (!inst.baseStats) inst.baseStats = { hp: 1, speed: inst.speed, damage: inst.damage };
            }

            Globals.enemies.push(inst);
            log(`Restored Enemy: ${inst.type}, HP: ${inst.hp}`);
        });

    }

    // START STANDARD SPAWN (Skip if we restored)
    if (Globals.enemies.length > 0 && !(Globals.levelMap[currentCoord] && Globals.levelMap[currentCoord].haunted)) return;

    // CHECK HAUNTED STATUS
    // If room is haunted, skip normal enemies and spawn Ghost immediately
    // const currentCoord = `${player.roomX},${player.roomY}`; // Already defined above
    if (Globals.levelMap[currentCoord] && Globals.levelMap[currentCoord].haunted) {
        log("The room is Haunted! The Ghost returns...");

        // Ensure ghostSpawned is true so we don't spawn another one later via timer
        Globals.ghostSpawned = true;

        const template = Globals.enemyTemplates["ghost"] || { hp: 2000, speed: 1.2, size: 50, type: "ghost" };
        const inst = JSON.parse(JSON.stringify(template));
        inst.maxHp = inst.hp; // Ensure Max HP for health bar
        // Inst config
        if (Globals.loreData) {
            // inst.lore = generateLore(inst);
            inst.lore = {
                displayName: "Player Snr",
                fullName: "Player Snr",
                nickname: "The Departed",
                title: "Player Snr"
            };
        }

        if (Globals.ghostHP !== undefined && Globals.ghostHP > 0) {
            inst.hp = Globals.ghostHP;
        } else {
            Globals.ghostHP = inst.hp;
        }

        inst.spawnTime = Date.now(); // FIX: Ensure spawnTime is set so lock timer works properly



        // Standard random placement or center
        inst.x = Globals.random() * (Globals.canvas.width - 60) + 30;
        inst.y = Globals.random() * (Globals.canvas.height - 60) + 30;
        inst.frozen = false; // Active immediately
        inst.invulnerable = false;

        Globals.enemies.push(inst);
        SFX.ghost();
        // return; // Don't skip normal spawns - user wants enemies + ghost
    }

    // FIX: If room is cleared, do NOT spawn normal enemies (but Ghost still spawns if haunted)
    if (Globals.roomData.cleared && !Globals.roomData.refilled) return;

    // Skip if explicitly set to 0 enemies
    if (Globals.roomData.enemyCount === 0) return;

    // Handle Explicit Boss Property (e.g. "boss": "enemies/bosses/boss1.json")
    if (Globals.roomData.boss) {
        const bossKey = Globals.roomData.boss.split('/').pop().replace('.json', '');
        const template = Globals.enemyTemplates[bossKey];

        if (template) {
            log("Spawning Boss from Property:", bossKey);
            const inst = JSON.parse(JSON.stringify(template));
            inst.templateId = bossKey;

            // Init Defaults (Avoid Center so portal doesn't trap them)
            inst.x = (Globals.canvas.width / 2);
            inst.y = (Globals.canvas.height / 4);
            if (inst.size) {
                inst.x -= inst.size / 2;
                inst.y -= inst.size / 2;
            }

            // Use template overrides if valid
            if (template.x !== undefined) inst.x = template.x;
            if (template.y !== undefined) inst.y = template.y;

            // Standard Init
            inst.frozen = true;
            inst.freezeEnd = freezeUntil;
            inst.invulnerable = true; // Wait for freeze

            // Ensure ID/Key is set for uniqueness/logic
            inst.isBoss = true;

            // Apply Always Angry stats for explicit bosses
            if (inst.alwaysAngry) {
                inst.mode = 'angry';
                inst.angryUntil = Infinity;
                if (!inst.baseStats) {
                    inst.baseStats = {
                        speed: inst.speed,
                        hp: inst.hp,
                        damage: inst.damage,
                        color: inst.color,
                        size: inst.size
                    };
                }
                const angryStats = Globals.gameData.enemyConfig?.modeStats?.angry;
                if (angryStats) {
                    if (angryStats.hp) inst.hp = (inst.baseStats?.hp || inst.hp || 10) * angryStats.hp;
                    if (angryStats.damage) inst.damage = (inst.baseStats?.damage || inst.damage || 1) * angryStats.damage;
                    if (angryStats.speed) inst.speed = (inst.baseStats?.speed || inst.speed || 1) * angryStats.speed;
                    if (angryStats.color) inst.color = angryStats.color;
                }
            }

            Globals.enemies.push(inst);
        } else {
            console.error("Boss Template Not Found for key:", bossKey);
        }
        // Deferred, not forgotten: the enemies you let run off this level are here (Escape.js)
        Globals.enemies.push(...bringRunaways(Globals.roomData, freezeUntil));
    }

    // Use roomData.enemies if defined (array of {type, count}), otherwise fallback
    // A rush room starts with its first wave
    const waves = rushWaves(Globals.roomData);
    if (waves.length) Globals.roomData._rush = { wave: 1 };
    const entries = waves[0]?.filter(g => g.chance == null || Globals.random() < g.chance) || Globals.roomData.enemies;
    if (entries && Array.isArray(entries)) {
        log(`Spawning enemies for room: ${Globals.roomData.name}`, entries);
        entries.forEach(group => spawnGroup(group, freezeUntil));
    } else {
        // Fallback: Random Grunts
        // FILTER: Don't spawn special enemies (Boss, Ghost) as randoms
        const validKeys = Object.keys(Globals.enemyTemplates).filter(k => !Globals.enemyTemplates[k].special).sort();
        const randomType = validKeys.length > 0 ? validKeys[Math.floor(Globals.random() * validKeys.length)] : "grunt";

        let count = 3 + Math.floor(Globals.random() * 3);
        if (Globals.gameData.difficulty) count += Globals.gameData.difficulty;

        const template = Globals.enemyTemplates[randomType] || { hp: 2, speed: 1, size: 25 };


        for (let i = 0; i < count; i++) {
            const inst = JSON.parse(JSON.stringify(template));
            inst.templateId = randomType; // Store ID for persistence lookup
            inst.x = Globals.random() * (Globals.canvas.width - 60) + 30;
            inst.y = Globals.random() * (Globals.canvas.height - 60) + 30;
            inst.frozen = true;
            inst.freezeEnd = freezeUntil;
            inst.invulnerable = true;

            // DIFFICULTY SPIKE: If Boss is Dead, 2x Stats
            if (Globals.bossKilled) {
                inst.hp = (inst.hp || 1) * 2;
                inst.speed = (inst.speed || 1) * 2;
                inst.damage = (inst.damage || 1) * 2;
                // Optional: visual indicator?
                inst.color = "red"; // Make them look angry? or just keep same.
            }

            Globals.enemies.push(inst);
        }
    }

    finishSpawn(Globals.enemies);
}

// Health bar maximum, lore and the boss-killed angry mode for newly spawned enemies
// How far a point is from an enemy's edge (below 0: inside it). A "wall" is a long thin bar along en.aim
// (Vertigo's box and blades, Bosses.js), so it is measured to the bar, not to a circle round its middle.
export function edgeDist(en, x, y) {
    if (en.shape !== 'wall') return Math.hypot(x - en.x, y - en.y) - en.size;
    const c = Math.cos(en.aim || 0), s = Math.sin(en.aim || 0), dx = x - en.x, dy = y - en.y;
    const along = Math.max(-en.w / 2, Math.min(en.w / 2, dx * c + dy * s));
    return Math.hypot(dx - along * c, dy - along * s) - en.h / 2;
}

// Whole body inside the walls (not the ghost, a trophy on show, or a limb that hangs off its body)
function keepInsideRoom(en) {
    if (!en || en.type === 'ghost' || en.type === 'ghost_trophy' || en.partOf || en.isStatDisplay || en.onShow || inTrophyRoom()) return;
    const w = Globals.canvas.width, h = Globals.canvas.height, r = en.size || 25;
    const fit = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));
    if (typeof en.x === 'number') en.x = fit(en.x, BOUNDARY + r, w - BOUNDARY - r);
    if (typeof en.y === 'number') en.y = fit(en.y, BOUNDARY + r, h - BOUNDARY - r);
}

export function finishSpawn(list) {
    toughen(list);
    const limbs = assemble(list);
    if (limbs.length && list !== Globals.enemies) list = [...list, ...limbs];

    // --- LATE BINDING: LORE & SPEECH & ANGRY MODE ---
    list.forEach(en => {
        // 0. Ensure MaxHP (for health bars)
        if (!en.maxHp) en.maxHp = en.hp;

        // 1. Generate Lore if missing
        if (!en.lore && Globals.loreData) {
            en.lore = generateLore(en);
        }

        // 1b. Keep the whole body inside the room's walls. Spawn spots only stay 30px from the edge, so a big one
        // (a mega is six times the size) could start half in the wall
        keepInsideRoom(en);

        // 2. Global Angry Mode (Boss Killed)
        if (Globals.bossKilled) {
            en.mode = 'angry';
            en.alwaysAngry = true;
            en.angryUntil = Infinity;

            // Apply Angry Stats immediately
            const angryStats = (Globals.gameData.enemyConfig && Globals.gameData.enemyConfig.modeStats && Globals.gameData.enemyConfig.modeStats.angry) ? Globals.gameData.enemyConfig.modeStats.angry : null;

            if (angryStats) {
                if (angryStats.damage) en.damage = (en.baseStats?.damage || en.damage || 1) * angryStats.damage;
                if (angryStats.speed) en.speed = (en.baseStats?.speed || en.speed || 1) * angryStats.speed;
                if (angryStats.color) en.color = angryStats.color;
            }
        }
    });
}

// --- RUSH ROOMS: start the next wave a moment after the last one is dead ---
export function updateRush(now = Date.now()) {
    const room = Globals.roomData;
    if (!rushPending(room) || now < (Globals.roomFreezeUntil || 0)) return;
    if (Globals.enemies.some(en => !en.isDead && !en.indestructible && en.type !== 'ghost')) return;

    const rush = room._rush, waves = rushWaves(room);
    if (!rush.nextAt) {
        rush.nextAt = now + (room.rush.delay ?? 1500);
        // A boss gets announced by name
        // An entry with "chance" only turns up now and then (Mr Brood with his wife); the seed decides
        rush.groups = waves[rush.wave].filter(g => g.chance == null || Globals.random() < g.chance);
        const bosses = rush.groups.map(g => Globals.enemyTemplates[g.type]).filter(t => t?.type === 'boss' || t?.type === 'miniboss');
        showBanner(bosses.some(t => t.type === 'boss') ? bosses.map(t => t.name).join(' & ') : `WAVE ${rush.wave + 1}/${waves.length}`);
        return;
    }
    if (now < rush.nextAt) return;

    rush.nextAt = null;
    const p = Globals.player;
    const groups = rush.groups || waves[rush.wave].filter(g => g.chance == null);
    rush.wave++;
    rush.groups = null;
    const wave = groups.flatMap(group => {
        const fixed = [group, group.moveType || {}].some(o => o.x || o.y);
        const spawned = spawnGroup(group, now + 700); // frozen (drawn white) for a moment: the spawn flash
        // Nobody appears on top of the player
        if (!fixed) spawned.forEach(en => {
            for (let i = 0; i < 20 && Math.hypot(en.x - p.x, en.y - p.y) < en.size + 120; i++) {
                en.x = Math.random() * (Globals.canvas.width - 60) + 30;
                en.y = Math.random() * (Globals.canvas.height - 60) + 30;
            }
        });
        return spawned;
    });
    finishSpawn(wave);
    relocateOutOfObstacles(wave);
    log(`Rush wave ${rush.wave}/${waves.length}: ${wave.length} enemies`);
}

// --- GAUNTLET: a spawn pad on the floor that makes enemies until it is destroyed ---
// Enemy JSON "spawner": { "spawnInterval": ms, "maxMinions": live at once, "spawns": [types or room enemy entries] }
function spawnerEntry(cfg) {
    const list = cfg.spawns || [];
    if (list.length) {
        const pick = list[Math.floor(Math.random() * list.length)];
        return typeof pick === 'string' ? { type: pick } : JSON.parse(JSON.stringify(pick));
    }
    // Default: the easiest normal enemy
    const normal = Object.entries(Globals.enemyTemplates).filter(([, t]) => !t.special).sort((a, b) => (a[1].hp || 1) - (b[1].hp || 1));
    return normal.length ? { type: normal[0][0] } : null;
}

// --- HALO, THE ELDER WARDEN (not plain Halo: her ring and 360 shot are enough): an enemy with "copiesYourGun" fires your gun's bullets (how many, the spread, speed, size, curve,
// homing, wall bounce), as they are right now. His own "gun" file fills in the rest; they always hurt you,
// at his damage, and never faster than once every half second.
const COPIED = ['speed', 'size', 'curve', 'number', 'spreadRate', 'homing', 'wallBounce', 'range', 'geometry'];
function copyOfYourGun(en) {
    const base = (en._ownGun ??= en.gunConfig);
    const yours = Globals.gun?.Bullet || {}, Bullet = { ...base.Bullet };
    COPIED.forEach(k => { if (yours[k] !== undefined) Bullet[k] = yours[k]; });
    Object.assign(Bullet, { canDamagePlayer: true, damage: base.Bullet?.damage || 1, fireRate: Math.max(0.5, base.Bullet?.fireRate || 1), colour: base.Bullet?.colour || en.color });
    return { ...base, Bullet };
}

export function liveMinions(pad) {
    return Globals.enemies.filter(e => e.minionOf === pad.spawnerId && !e.isDead);
}

function updateSpawner(pad, now) {
    const { spawnInterval = 3000, maxMinions = 6 } = pad.spawner;
    if (!pad.spawnerId) pad.spawnerId = Math.random().toString(36).slice(2);
    if (!pad.nextSpawnAt || liveMinions(pad).length >= maxMinions) { pad.nextSpawnAt = now + spawnInterval; return; }
    if (now < pad.nextSpawnAt) return;
    pad.nextSpawnAt = now + spawnInterval;

    const entry = spawnerEntry(pad.spawner);
    if (!entry) return;
    // Come out beside the pad, in the room and not on top of the player
    const w = Globals.canvas.width, h = Globals.canvas.height, p = Globals.player;
    const spots = Array.from({ length: 12 }, (_, i) => {
        const a = Math.random() * 0.5 + (i / 12) * Math.PI * 2, d = pad.size + 30;
        return { x: pad.x + Math.cos(a) * d, y: pad.y + Math.sin(a) * d };
    }).filter(s => s.x > BOUNDARY + 25 && s.x < w - BOUNDARY - 25 && s.y > BOUNDARY + 25 && s.y < h - BOUNDARY - 25);
    const clear = spots.filter(s => Math.hypot(s.x - p.x, s.y - p.y) > 90);
    const pool = clear.length ? clear : spots;
    const spot = pool[Math.floor(Math.random() * pool.length)] || { x: pad.x, y: pad.y };
    entry.count = 1;
    entry.x = spot.x;
    entry.y = spot.y;

    const minions = spawnGroup(entry, now + 500); // frozen (drawn white) for a moment: the spawn flash
    finishSpawn(minions);
    minions.forEach(m => { m.isMinion = true; m.minionOf = pad.spawnerId; });
    relocateOutOfObstacles(minions);
    minions.forEach(m => {
        for (let i = 0; i < 10; i++) {
            Globals.particles.push({
                x: m.x, y: m.y, vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5,
                life: 1.0, maxLife: 0.6, size: 3, color: pad.color
            });
        }
    });
}

export function updateEnemies() {
    const now = Date.now();
    const isRoomFrozen = now < Globals.roomFreezeUntil;

    Globals.enemies.forEach((en, ei) => {
        // 1. Skip if dead
        if (en.isDead) {
            en.deathTimer--;
            if (en.deathTimer <= 0) Globals.enemies.splice(ei, 1);
            return;
        }

        // GHOST SPEECH - Idle Chatter
        if (en.type === 'ghost' || en.type === 'ghost_trophy') triggerSpeech(en, 'idle');

        // A boss (or anything with "speech": { "entry": [...] } in its JSON) says its line once the boss intro is over
        if (!en.saidEntry && now >= (Globals.bossIntroEndTime || 0) && !en.isStatDisplay && !en.onShow && !inTrophyRoom()) {
            en.saidEntry = true;
            sayLine(en, 'entry');
        }

        // ROOM FREEZE OVERRIDE
        if (isRoomFrozen && !en.isStatDisplay && !en.onShow) {
            en.frozen = true;
            en.invulnerable = true;
        } else {
            const isEffectFrozen = en.freezeEnd && now < en.freezeEnd;
            if (!isEffectFrozen) {
                en.frozen = false;
                en.invulnerable = false;
                en.iced = false;
            } else if (en.iced) {
                en.invulnerable = false; // frozen by your shot: it can always be hurt (it used to keep the room freeze's
                                         // invulnerability while shots kept re-freezing it, and never died)
            }
        }

        // Angry Timer Revert
        if (en.mode === 'angry' && !en.alwaysAngry && en.angryUntil && now > en.angryUntil) {
            en.mode = 'normal';
            if (en.baseStats) {
                // Revert Stats
                en.speed = en.baseStats.speed;
                en.damage = en.baseStats.damage;
                // HP Handling: Maintain current HP percentage or just cap? 
                // If we drop max HP (implied by baseStats.hp being lower), we should probably ensure current hp isn't > base.
                // But en.hp is used as current HP. 
                // Simple approach: If current HP > base HP, cap it.
                if (en.hp > en.baseStats.hp) en.hp = en.baseStats.hp;

                en.color = en.baseStats.color;

                // Reset size if we changed it? (Angry doesn't usually change size but safe to have)
                en.size = en.baseStats.size;
            }
        }

        // A spawn pad is part of the floor: nothing moves it
        if (en.spawner) {
            en.padX ??= en.x; en.padY ??= en.y;
            en.x = en.padX; en.y = en.padY;
            if (!en.frozen) updateSpawner(en, now);
        }

        // 2. Frozen/Movement Logic
        if (!en.frozen) {
            // --- STATIC MOVEMENT CHECK ---
            let isStatic = isHolding(en); // busy with a boss move
            if (en.moveType) {
                if (en.moveType === 'static') isStatic = true;
                if (typeof en.moveType === 'object' && en.moveType.type === 'static') isStatic = true;
                // 'track' type (or undefined) falls through to default movement below
            }

            if (!isStatic) {
                // --- STEERING BEHAVIORS ---
                // Determine Move Strategy
                const isRunAway = en.moveType === 'runAway' || (typeof en.moveType === 'object' && en.moveType.type === 'runAway');
                const isWander = en.moveType === 'wander' || en.moveType?.type === 'wander';

                // 1. Seek (or Flee) Player
                let dx = Globals.player.x - en.x;
                let dy = Globals.player.y - en.y;
                const distToPlayer = Math.hypot(dx, dy);
                let dirX = 0, dirY = 0;

                let factor = isRunAway ? -1.0 : 1.0;
                let isFleeingTrophy = false;

                // --- GHOST TROPHY FLEE LOGIC ---
                if (en.type === 'ghost_trophy' || (en.type === 'ghost' && (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy'))) {
                    if (distToPlayer < 150) {
                        isFleeingTrophy = true;
                        factor = -1.5; // Flee quickly when close
                    }
                }

                if (isFleeingTrophy || (!isWander && distToPlayer > 0.1)) {
                    // Seek or Flee
                    dirX = (dx / distToPlayer) * factor;
                    dirY = (dy / distToPlayer) * factor;
                } else if (isWander) {
                    if (en.wanderAngle === undefined) en.wanderAngle = Math.random() * Math.PI * 2;
                    en.wanderAngle += (Math.random() - 0.5) * 0.5; // Turn slightly
                    if (distToPlayer < (en.flees || 0)) en.wanderAngle = Math.atan2(-dy, -dx); // too close: off it goes
                    dirX = Math.cos(en.wanderAngle);
                    dirY = Math.sin(en.wanderAngle);
                }

                // 2. Avoid Bombs
                const AVOID_WEIGHT = 4.0;
                // Heavy enemies (Bosses, Large Variants) don't fear bombs, they kick them.
                const isHeavy = (en.type === 'boss' || (en.size && en.size >= 35));

                if (!isHeavy) {
                    for (const b of Globals.bombs) {
                        if (b.solid && !b.exploding) {
                            const bdx = en.x - b.x; const bdy = en.y - b.y;
                            const bDist = Math.hypot(bdx, bdy);
                            const safeDist = en.size + (b.baseR || 15) + 50;
                            if (bDist < safeDist) {
                                const push = (safeDist - bDist) / safeDist;
                                if (bDist > 0) { dirX += (bdx / bDist) * push * AVOID_WEIGHT; dirY += (bdy / bDist) * push * AVOID_WEIGHT; }
                            }
                        }
                    }
                } else {
                    // Heavy Enemy Bomb Kicking Logic
                    for (const b of Globals.bombs) {
                        if (b.solid && !b.exploding) {
                            const dist = Math.hypot(en.x - b.x, en.y - b.y);
                            // Check simpler collision radius
                            if (dist < en.size + (b.baseR || 15)) {
                                // Kick!
                                const angle = Math.atan2(b.y - en.y, b.x - en.x);
                                const force = 8.0; // Strong kick
                                b.vx = Math.cos(angle) * force;
                                b.vy = Math.sin(angle) * force;
                                b.moveable = true; // Ensure it slides
                            }
                        }
                    }
                }

                // 2.2 Avoid Solid Enemies (e.g. Turrets)
                for (const other of Globals.enemies) {
                    if (other !== en && !other.isDead && other.solid) {
                        const odx = en.x - other.x; const ody = en.y - other.y;
                        const oDist = Math.hypot(odx, ody);
                        const safeDist = en.size + other.size + 40; // Detection range
                        if (oDist < safeDist) {
                            const push = (safeDist - oDist) / safeDist;
                            if (oDist > 0) {
                                dirX += (odx / oDist) * push * AVOID_WEIGHT;
                                dirY += (ody / oDist) * push * AVOID_WEIGHT;
                            }
                        }
                    }
                }

                // 2.5 Avoid Walls (Stay in Room)
                const WALL_DETECT_DIST = 30;
                const WALL_PUSH_WEIGHT = 1.5; // Reduced so they can corner the player

                if (en.x < BOUNDARY + WALL_DETECT_DIST) dirX += WALL_PUSH_WEIGHT * ((BOUNDARY + WALL_DETECT_DIST - en.x) / WALL_DETECT_DIST);
                if (en.x > Globals.canvas.width - BOUNDARY - WALL_DETECT_DIST) dirX -= WALL_PUSH_WEIGHT * ((en.x - (Globals.canvas.width - BOUNDARY - WALL_DETECT_DIST)) / WALL_DETECT_DIST);
                const topEdge = en.topEdge ?? BOUNDARY;
                const bottomEdge = en.bottomEdge ?? Globals.canvas.height - BOUNDARY;
                if (en.y < topEdge + WALL_DETECT_DIST) dirY += WALL_PUSH_WEIGHT * ((topEdge + WALL_DETECT_DIST - en.y) / WALL_DETECT_DIST);
                if (en.y > bottomEdge - WALL_DETECT_DIST) dirY -= WALL_PUSH_WEIGHT * ((en.y - (bottomEdge - WALL_DETECT_DIST)) / WALL_DETECT_DIST);

                // 2.6 Avoid room obstacles (walls, crates, pits)
                const ghostly = en.type === 'ghost' || en.type === 'ghost_trophy' || en.flying;
                if (!ghostly) {
                    const av = obstacleAvoidance(en.x, en.y, en.size || 15, WALL_DETECT_DIST, isBoxy(en));
                    dirX += av.x * WALL_PUSH_WEIGHT * 2;
                    dirY += av.y * WALL_PUSH_WEIGHT * 2;
                }

                // 3. Separation
                const SEP_WEIGHT = 6.0; // Increased for stronger push
                Globals.enemies.forEach((other, oi) => {
                    if (ei === oi || other.isDead) return;
                    if (en.partOf || other.partOf) return; // limbs go where their body goes
                    if (isFleeingTrophy && en.isStatDisplay) return; // getting away from you comes first
                    const odx = en.x - other.x; const ody = en.y - other.y;
                    const odist = Math.hypot(odx, ody);
                    // Full size check (big trophies may overlap a bit, or they would pin each other down)
                    const checkDist = en.isStatDisplay ? Math.min(25, en.size) + Math.min(25, other.size) : en.size + other.size;
                    if (odist < checkDist) {
                        const overlap = checkDist - odist;
                        if (odist === 0) {
                            // Random spread if exact overlap
                            const rx = (Math.random() - 0.5) * 2;
                            const ry = (Math.random() - 0.5) * 2;
                            dirX += rx * 10; dirY += ry * 10;
                            en.x += rx; en.y += ry; // Hard nudge
                        } else {
                            const push = (checkDist - odist) / checkDist;
                            // Cubic push for steering velocity
                            const strongPush = push * push * push;
                            dirX += (odx / odist) * strongPush * SEP_WEIGHT * 5;
                            dirY += (ody / odist) * strongPush * SEP_WEIGHT * 5;

                            // HARD MOVEMENT RESOLVE (Fix stuck enemies)
                            const resolveFactor = 0.1;
                            en.x += (odx / odist) * overlap * resolveFactor;
                            en.y += (ody / odist) * overlap * resolveFactor;
                        }
                    }
                });

                // 4. Move
                const finalMag = Math.hypot(dirX, dirY);
                if (finalMag > 0) {
                    // Scared trophies hurry, even the slow ones
                    const speed = isFleeingTrophy && en.isStatDisplay ? Math.max(en.speed, 1) * 1.5 : en.speed;
                    const vx = (dirX / finalMag) * speed;
                    const vy = (dirY / finalMag) * speed;

                    // Collision Check
                    const isBlocked = (tx, ty) => {
                        // Room obstacles (ghosts drift through them)
                        if (!ghostly && obstacleBlocks(tx, ty, en.size || 15, 'enemy', isBoxy(en))) return true;
                        // Check Bombs
                        for (const b of Globals.bombs) {
                            if (b.solid && !b.exploding && Math.hypot(tx - b.x, ty - b.y) < en.size + (b.baseR || 15)) return true;
                        }
                        // Check Solid Enemies (e.g. Turrets)
                        for (const other of Globals.enemies) {
                            if (other === en || other.isDead || !other.solid) continue;
                            const dist = Math.hypot(tx - other.x, ty - other.y);
                            if (dist < en.size + other.size) return true;
                        }
                        return false;
                    };
                    const nextX = en.x + vx; const nextY = en.y + vy;

                    // Helper to clamp
                    const clampX = (v) => Math.max(BOUNDARY + en.size / 2, Math.min(Globals.canvas.width - BOUNDARY - en.size / 2, v));
                    const clampY = (v) => en.topEdge !== undefined ? Math.max(topEdge, Math.min(bottomEdge, v))
                        : Math.max(BOUNDARY + en.size / 2, Math.min(Globals.canvas.height - BOUNDARY - en.size / 2, v));

                    if (!isBlocked(nextX, nextY)) {
                        en.x = clampX(nextX);
                        en.y = clampY(nextY);
                    }
                    else if (!isBlocked(nextX, en.y)) { en.x = clampX(nextX); }
                    else if (!isBlocked(en.x, nextY)) { en.y = clampY(nextY); }
                }
            } // End !isStatic

            // --- GUN LOGIC ---
            if (en.gun && typeof en.gun === 'string' && !en.gunConfig) {
                if (!en.gunLoading) {
                    en.gunLoading = true;
                    fetch(en.gun)
                        .then(r => r.json())
                        .then(d => {
                            en.gunConfig = d;
                            en.gunLoading = false;
                            log(`Loaded Enemy Gun: ${en.gun}`, d.Bullet?.canDamagePlayer ? "Has Damage" : "NO DAMAGE", d);
                        })
                        .catch(e => { en.gunConfig = { error: true }; });
                }
            }
            if (en.copiesYourGun && (en._ownGun || (en.gunConfig && !en.gunConfig.error))) en.gunConfig = copyOfYourGun(en); // the Elder Warden: your bullets, as they are right now (once his own gun has loaded)
            if (en.gunConfig && !en.gunConfig.error && Globals.player.hp > 0) {
                const dist = Math.hypot(Globals.player.x - en.x, Globals.player.y - en.y);
                if (dist < 500) {
                    let fireRate = (en.gunConfig.Bullet?.fireRate || 1) * 1000;

                    // Apply Angry Fire Rate Modifier
                    if (en.mode === 'angry') {
                        const config = Globals.gameData.enemyConfig || {};
                        const angryStats = config.modeStats?.angry;
                        if (angryStats && angryStats.fireRate) {
                            fireRate *= angryStats.fireRate;
                        }
                    }

                    if (!en.lastShot || now - en.lastShot > fireRate) {
                        const aim = Math.atan2(Globals.player.y - en.y, Globals.player.x - en.x);
                        const speed = en.gunConfig.Bullet?.speed || 4;
                        // "number" shots in a fan "spreadRate" radians apart, as your gun does
                        const count = en.gunConfig.Bullet?.number || 1, spreadRate = en.gunConfig.Bullet?.spreadRate || 0.2;
                        for (let k = 0; k < count; k++) {
                            const angle = aim + (count > 1 ? (k - (count - 1) / 2) * spreadRate : 0);
                            const vx = Math.cos(angle) * speed; const vy = Math.sin(angle) * speed;
                            const sx = en.x + Math.cos(angle) * (en.size + 5); const sy = en.y + Math.sin(angle) * (en.size + 5);
                            spawnBullet(sx, sy, vx, vy, en.gunConfig, "enemy", en);
                        }
                        en.lastShot = now;
                    }
                }
            }
        } // End !en.frozen

        // 3. Player Collision (Thorns)
        // Skip for trophy display
        if (!en.isStatDisplay && !en.onShow) {
            if (edgeDist(en, Globals.player.x, Globals.player.y) < Globals.player.size) {
                const baseDmg = Globals.gun.Bullet?.damage || 1;
                const thornsDmg = baseDmg / 2;
                if (en.moves) {
                    // A boss lands on you and stays there, so count a shove four times a second, not every frame.
                    // Dazed, it hurts it more (and doesn't hurt you)
                    if (now >= (en.nextShove || 0) && !en.frozen && !en.invulnerable && !en.indestructible && !en.walledIn) {
                        en.nextShove = now + 250;
                        en.hp -= thornsDmg * (isStunned(en) ? 2 : 1);
                        en.lastHitBy = 'contact';
                        en.hitTimer = 5;
                        // A shove that doesn't hurt you back (a harmless boss like Pip, or a dazed one) still lands:
                        // a squeal and a bump, so you hear it and the pad feels it (the shake rumbles, Gamepad.js)
                        if (en.harmless || isStunned(en)) {
                            SFX.yelp(0.15);
                            if (Globals.screenShake) { Globals.screenShake.power = Math.max(Globals.screenShake.endAt > now ? Globals.screenShake.power : 0, 5); Globals.screenShake.endAt = Math.max(Globals.screenShake.endAt || 0, now + 140); }
                        }
                    }
                } else if (thornsDmg > 0 && !en.frozen && !en.invulnerable && !en.indestructible) {
                    en.hp -= thornsDmg;
                    en.lastHitBy = 'contact'; // (it ran into you: that kill doesn't end a pacifist streak)
                    en.hitTimer = 5;
                    if (en.hp <= 0 && !en.isDead) { // Kill check handled by shared block below? No, separate logs usually.
                        // But shared block is safer. Let's rely on falling through.
                    }
                }
                if (!isStunned(en) && !en.harmless) playerHit(en, true, true, true); // "harmless": it only runs
            }
        }

        // 4. BULLET COLLISION
        Globals.bullets.forEach((b, bi) => {
            if (en.isStatDisplay || en.onShow) return;
            // Skip checks only if invulnerable AND NOT explicitly solid
            // (Standard enemies are valid targets, but if invulnerable we usually skip unless solid)
            // Default "solid" to false if undefined? No, standard behavior for invuln is pass-through.
            // If user sets "solid": true, we process collision even if invuln.
            // The pacifier's bubble pops on anyone, frozen or not, and that's all
            if (b.bubbles && edgeDist(en, b.x, b.y) < (b.size || 5)) {
                popBubble(b, en);
                const at = Globals.bullets.indexOf(b);
                if (at !== -1) Globals.bullets.splice(at, 1);
                return;
            }
            if (en.invulnerable && !en.solid) return;

            if (b.ownerType === 'enemy') return;
            if (edgeDist(en, b.x, b.y) < (b.size || 5)) {
                if (Globals.gun.Bullet?.pierce && b.hitEnemies?.includes(ei)) return;

                // Track Accuracy (Perfect Bonus)
                Globals.hitsInRoom++;
                b.hasHit = true;

                let finalDamage = (b.damage || 1) * (isStunned(en) ? 2 : 1);
                const isCrit = Math.random() < (Globals.gun.Bullet?.critChance || 0);
                if (en.type !== 'ghost' && isCrit) {
                    finalDamage *= (Globals.gun.Bullet?.critDamage || 2);
                    en.lastHitCritical = true;
                    log(`CRIT! Chance: ${Globals.gun.Bullet?.critChance}, Damage: ${finalDamage}`);
                    SFX.yelp();

                    // Add hit particle
                    const hitColor = en.color || en.baseStats?.color || 'white';
                    Globals.particles.push({
                        x: en.x + (Math.random() - 0.5) * en.size,
                        y: en.y + (Math.random() - 0.5) * en.size,
                        vx: (Math.random() - 0.5) * 5,
                        vy: (Math.random() - 0.5) * 5,
                        life: 0.5,
                        maxLife: 0.5,
                        size: 3,
                        color: hitColor
                    });
                    // Critical Hit Particles (Red + 50% Larger)
                    for (let i = 0; i < 8; i++) {
                        Globals.particles.push({
                            x: b.x,
                            y: b.y,
                            vx: (Math.random() - 0.5) * 5, // Explosion velocity
                            vy: (Math.random() - 0.5) * 5,
                            life: 1.0,
                            maxLife: 0.6,
                            size: (b.size || 5) * 0.75, // 50% larger than normal 0.5 mult
                            color: "red"
                        });
                    }
                } else {
                    en.lastHitCritical = false;
                }

                if (!en.indestructible && !en.invulnerable && !en.walledIn && Date.now() >= Globals.bossIntroEndTime) { // Only damage if not invuln/indestructible AND intro finished
                    en.hp -= finalDamage;
                    en.lastHitBy = b.ownerType === 'enemy' ? 'enemy' : 'weapon'; // (another enemy's shot isn't your kill)
                    if (en.type === 'ghost') Globals.ghostHP = en.hp; // Sync Persistence
                    en.hitTimer = 10;

                    // Speech: Hit
                    if (!en.spawner) triggerSpeech(en, 'hit');

                    // Angry After Hit Logic
                    if (en.angryAfterHit && Math.random() < en.angryAfterHit) {
                        const config = Globals.gameData.enemyConfig || {};
                        const angryStats = config.modeStats?.angry;
                        if (angryStats) {
                            // Ensure base stats are captured if they weren't already (e.g. if spawned without applyEnemyConfig or weird state)
                            if (!en.baseStats) {
                                en.baseStats = {
                                    speed: en.speed,
                                    hp: en.hp,
                                    damage: en.damage,
                                    color: en.color,
                                    size: en.size
                                };
                            }

                            // If already angry, just extend timer
                            if (en.mode === 'angry') {
                                if (!en.alwaysAngry && !Globals.bossKilled) {
                                    const duration = en.angryTime || angryStats.angryTime;
                                    if (duration) {
                                        en.angryUntil = Date.now() + duration;
                                    }
                                } else if (Globals.bossKilled) {
                                    en.alwaysAngry = true;
                                    en.angryUntil = Infinity;
                                }
                            } else {
                                // Become Angry
                                en.mode = 'angry';

                                // Apply Angry Stats (similar to applyEnemyConfig)
                                if (angryStats.damage) en.damage = (en.baseStats.damage || 1) * angryStats.damage;

                                // Special handling for speedy variant speed in angry mode
                                // We need to check variant. Assuming en.variant is set.
                                if (en.variant === 'speedy' && angryStats.speedySpeed) {
                                    en.speed = (en.baseStats.speed || 1) * angryStats.speedySpeed;
                                } else if (angryStats.speed) {
                                    // Use base speed * angry multiplier
                                    en.speed = (en.baseStats.speed || 1) * angryStats.speed;
                                }

                                if (angryStats.color) en.color = angryStats.color;

                                // Timer
                                if (en.alwaysAngry) {
                                    en.angryUntil = Infinity;
                                } else {
                                    const duration = en.angryTime || angryStats.angryTime;
                                    if (duration) {
                                        en.angryUntil = Date.now() + duration;
                                    }
                                }

                                log(`${en.type} became ANGRY!`);
                                SFX.scream();
                                spawnFloatingText(en.x, en.y - 30, "RAAAGH!", "red");

                                // Speech: Angry
                                triggerSpeech(en, 'angry');
                            }
                        }
                    }

                    // Enemy JSON "staysAngryWhenHit": once it's angry, a hit keeps it angry for good
                    if (en.staysAngryWhenHit && en.mode === 'angry') en.angryUntil = Infinity;
                }

                // Explode/Remove bullet if it hit something solid or took damage
                // If it took damage, it's a hit.
                // If it didn't take damage (indestructible/invuln) BUT is solid, it's a hit.
                SFX.explode(0.08);

                // Freeze: never one that can't be hurt, nor one that is still frozen or just thawed (so a fast gun
                // can't keep it locked). The chance is capped (game.json "freezeCap"), however many you pick up.
                const freezeChance = Math.min(Globals.gameData?.freezeCap ?? FREEZE_CAP, Globals.gun.Bullet?.freezeChance || 0);
                if (en.type !== 'ghost' && !en.invulnerable && !en.frozen && now >= (en.freezeImmuneUntil || 0) && Math.random() < freezeChance) {
                    en.frozen = true;
                    en.iced = true; // frozen by your shot: it can still be hurt, so it looks icy, not white (see drawEnemies)
                    en.freezeEnd = now + Math.min(Globals.gameData?.freezeMaxMs ?? FREEZE_MAX_MS, Globals.gun.Bullet?.freezeDuration || 1000);
                    en.freezeImmuneUntil = en.freezeEnd + FREEZE_REST_MS;
                }

                if (Globals.gun.Bullet?.Explode?.active && !b.isShard) spawnBulletShards(b);

                if (Globals.gun.Bullet?.pierce) {
                    if (!b.hitEnemies) b.hitEnemies = [];
                    b.hitEnemies.push(ei);
                    b.damage *= 0.5;
                    if (b.damage <= 0.1) Globals.bullets.splice(bi, 1);
                } else {
                    Globals.bullets.splice(bi, 1);
                }
            }
        });

        // 5. DEATH CHECK
        if (en.hp <= 0 && !en.isDead && !en.indestructible) {
            en.isDead = true;
            en.deathTimer = 30;
            log(`Enemy died: ${en.type}`);
            if (!familyLeft(en)) sayLine(en, 'death'); // a boss's last words (only when the whole of it is gone)

            // DROP GREEN SHARDS (Difficulty Based)
            if (en.type === 'miniboss' && familyLeft(en)) {
                SFX.explode(0.3); // half of it: the other half fights on
            } else if (en.type !== 'boss') { // Bosses drop Red Shards separately
                const amount = calculateShardDrop('green', 'killEnemy', en);
                //update kill enemy global counter
                if (!en.partOf) updateGameStats('kill', en); // a limb isn't a creature

                if (amount > 0 && !en.isMinion) { // a gauntlet's minions drop nothing, so they can't be farmed
                    spawnCurrencyShard(en.x, en.y, 'green', amount);
                }

                // UNLOCK ITEM DROP (New Logic for Normal Enemies)
                const unlockCfg = en.gunConfig?.unlockItem || en.unlockItem;
                if (unlockCfg && unlockCfg.active && !en.isMinion) {
                    const chance = unlockCfg.unlockChance || 0; // Default 0 for normal enemies unless configured
                    if (Math.random() <= chance) {
                        const count = unlockCfg.count || 1;
                        let finalFilter = (typeof unlockCfg.rarity === 'object') ? unlockCfg.rarity : null;
                        if (typeof unlockCfg.rarity === 'string') finalFilter = { [unlockCfg.rarity]: true };

                        for (let i = 0; i < count; i++) {
                            spawnUnlockItem(en.x + (i * 20), en.y, false, finalFilter);
                        }
                    }
                }
            }

            if (en.type === 'boss' && familyLeft(en)) {
                SFX.explode(0.3); // one piece of it: the rest fight on
            } else if (en.type === 'boss') {
                log("BOSS DEFEATED! The Curse Strengthens... Resetting Rooms!");
                SFX.explode(0.5);

                // RED SHARD REWARD
                const amount = calculateShardDrop('red', 'killBoss', en);
                //update kill enemy global counter
                updateGameStats('bossKill', en);
                spawnCurrencyShard(en.x, en.y, 'red', amount);

                // In a boss rush the curse (and the prize) waits for the last one
                const moreBosses = rushPending(Globals.roomData) || Globals.enemies.some(o => o !== en && o.type === 'boss' && !o.isDead);
                if (moreBosses) return;

                Globals.bossKilled = true;
                // Its gauntlets (Echo's) and what they made go with it: they were its, and no kill of yours
                Globals.enemies.forEach(o => {
                    if (o !== en && !o.isDead && (o.spawner || (o.isMinion && !o.partOf))) { o.isDead = true; o.deathTimer = 30; o.lastHitBy = 'boss'; }
                });

                // UNLOCK ITEM DROP (New Logic for Enemies & Bosses)
                const unlockCfg = en.gunConfig?.unlockItem || en.unlockItem || Globals.roomData.unlockItem;
                // Note: en.unlockItem comes from enemy JSON (e.g. Grunt/Tank)

                if (unlockCfg && unlockCfg.active) {
                    const chance = unlockCfg.unlockChance || 1;
                    log(`Enemy/Boss Defeated! Checking unlock drop. Chance: ${chance}`);

                    if (Math.random() <= chance) {
                        const count = unlockCfg.count || 1;
                        const rarityFilter = (typeof unlockCfg.rarity === 'object') ? unlockCfg.rarity : null;
                        // If rarity is a string "common", convert to filter? 
                        // Legacy support: if rarity is string, make object { [str]: true }
                        let finalFilter = rarityFilter;
                        if (typeof unlockCfg.rarity === 'string') {
                            finalFilter = { [unlockCfg.rarity]: true };
                        }

                        log(`Roll Success! Spawning ${count} unlock items. Filter:`, finalFilter);
                        for (let i = 0; i < count; i++) {
                            spawnUnlockItem(en.x + (i * 20), en.y, en.type === 'boss', finalFilter);
                        }
                    } else {
                        log("Unlock Roll Failed.");
                    }
                }

                // Clear Rooms
                Object.keys(Globals.visitedRooms).forEach(key => {
                    if (key !== `${Globals.player.roomX},${Globals.player.roomY}`) {
                        if (Globals.levelMap[key]) {
                            Globals.levelMap[key].cleared = false;
                            if (Globals.levelMap[key].roomData?.doors) {
                                Object.values(Globals.levelMap[key].roomData.doors).forEach(d => d.forcedOpen = true);
                            }
                        }
                    }
                });
            } else if (en.type === 'ghost') {
                log("Ghost Defeated!");
                Globals.ghostKilled = true;
                if (Globals.gameData.rewards && Globals.gameData.rewards.ghost) {
                    spawnRoomRewards(Globals.gameData.rewards.ghost, "GHOST BONUS");
                    emit(EVENTS.BONUS, { kind: 'ghost' });

                    if (Globals.elements.perfect) {
                        Globals.elements.perfect.innerText = "GHOST BONUS!";
                        Globals.elements.perfect.classList.add('show');
                        setTimeout(() => Globals.elements.perfect.classList.remove('show'), 2000);
                    }

                    const specialPath = Globals.gameData.rewards.ghost.special?.item;
                    if (specialPath) {
                        (async () => {
                            try {
                                const cleanPath = specialPath.trim();
                                const url = (cleanPath.startsWith('json') || cleanPath.startsWith('/json'))
                                    ? cleanPath
                                    : ("json" + (cleanPath.startsWith('/') ? cleanPath : '/' + cleanPath));
                                log("Loading Special Ghost Item:", cleanPath, "->", url);

                                const res = await fetch(`${url}`);
                                if (res.ok) {
                                    const itemData = await res.json();
                                    Globals.groundItems.push({
                                        x: en.x, y: en.y,
                                        data: itemData,
                                        roomX: Globals.player.roomX, roomY: Globals.player.roomY,
                                        vx: (Math.random() - 0.5) * 5, vy: (Math.random() - 0.5) * 5,
                                        friction: 0.9, solid: true, moveable: true, size: 15, floatOffset: Math.random() * 100
                                    });
                                    log("Spawned Special Ghost Item:", itemData.name);
                                    spawnFloatingText(en.x, en.y - 40, "SPECIAL DROP!", "#e74c3c");
                                }
                            } catch (e) { console.error(e); }
                        })();
                    }
                }
            }
        }
    });

    updateTransformers(now);
    updateBosses(now);

    // SPAWN PORTAL IF BOSS IS DEAD     AND NO ENEMIES LEFT
    // Only spawn portal in the BOSS ROOM
    const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`;
    // Check for active threats (ignore indestructible/static like turrets)
    const activeThreats = Globals.enemies.filter(en => !en.isDead && !en.indestructible);

    const isMatrixRoom = Globals.roomData._type === 'matrix' || Globals.roomData.name === "Guns Lots of Guns";

    if (Globals.roomData.isBoss && activeThreats.length === 0 && !rushPending(Globals.roomData) && !Globals.portal.active && !isMatrixRoom && !holdsPortal(Globals.roomData)) {
        Globals.portal.active = true;
        Globals.portal.scrapping = false; // Reset flags
        Globals.portal.finished = false;
        Globals.portal.x = Globals.canvas.width / 2;
        Globals.portal.y = Globals.canvas.height / 2;
        log("Room Clear! Spawning Portal.");
    }
}

// Rooms the ghost will not enter ("what is she scared of?")
const GHOST_FREE_ROOM_TYPES = ['boss', 'shop', 'home', 'matrix', 'start'];

function isGhostFreeRoom(room) {
    if (!room) return false;
    if (room.isBoss) return room._finale?.stage !== 'taunt'; // (but she comes for you at the end of the boss rush)
    return GHOST_FREE_ROOM_TYPES.includes(room.type) || GHOST_FREE_ROOM_TYPES.includes(room._type);
}

// The walls slide back out once the ghost is gone (a squeeze room looks after its own walls)
function openWalls() {
    if (Globals.roomShrinkSize > 0 && !isSqueezing()) {
        Globals.roomShrinkSize = Math.max(0, Globals.roomShrinkSize - 2); // Fast expand
    }
}

export function updateGhost() {
    if (Globals.gameState !== STATES.PLAY) return;

    // GHOST EXCLUSION: Boss, Shop, Home, Matrix, Start
    // If we are in these rooms, ensure ghost is gone.
    if (isGhostFreeRoom(Globals.roomData)) {
        if (Globals.ghostSpawned) {
            Globals.enemies = Globals.enemies.filter(e => e.type !== 'ghost' && e.type !== 'ghost_trophy');
            Globals.ghostSpawned = false;
            Globals.ghostEntry = null; // Clear entry point
        }
        openWalls();
        return;
    }

    // Check if Ghost should spawn
    const now = Date.now();
    // Use config from gameData, default if missing
    const ghostConfig = Globals.gameData.ghost || { spawn: true, roomGhostTimer: 10000 };

    // DELAY: If enemies are still alive (locking the room), hold the timer at zero.
    // This allows the player to fight without the ghost timer ticking down.
    // Check purely for combat enemies to avoid circular dependency with isRoomLocked()
    // EXCEPTION: If ghostEntry is set (ghost is following), we IGNORE this check and spawn immediately.
    const aliveEnemies = Globals.enemies.filter(en => !en.isDead);
    const combatMock = aliveEnemies.filter(en => en.type !== 'ghost');

    // (Nor in a chase, where the ghost comes whether or not there are enemies.)
    // (Nor while a puzzle is being done: nothing dies in a puzzle room.)
    if (!Globals.ghostEntry && (combatMock.length > 0 || puzzlePending()) && !isChase()) {
        Globals.roomStartTime = now;
        return;
    }

    // Only spawn if:
    // 1. Config enabled
    // 2. Not already spawned in this room
    // 3. Time exceeded
    const wait = ghostConfig.roomGhostTimer - (now - Globals.roomStartTime);
    if (ghostConfig.spawn && !Globals.ghostSpawned && !isChase() && wait > 0 && wait < 5000) emit(EVENTS.GHOST_NEAR);
    if (ghostConfig.spawn && !Globals.ghostSpawned && (now - Globals.roomStartTime > ghostConfig.roomGhostTimer)) {
        if (Globals.player.roomX === 0 && Globals.player.roomY === 0) return; // Start room coord (welcome screen spawn) - kept as a backstop

        log("THE GHOST APPEARS!");
        Globals.ghostSpawned = true;
        emit(EVENTS.GHOST_APPEARED, { x: Globals.player.roomX, y: Globals.player.roomY });

        // Mark room as Haunted (Persistent). In a chase she comes in after you anyway.
        const currentCoord = `${Globals.player.roomX},${Globals.player.roomY}`;
        if (Globals.levelMap[currentCoord] && !isChase()) {
            Globals.levelMap[currentCoord].haunted = true;
            rollGhostModifier(Globals.roomData); // now and then she brings a twist (a haunted room keeps it)
        }

        // Spawn Ghost
        const template = Globals.enemyTemplates["ghost"] || {
            hp: 2000, speed: 1.2, damage: 1000, size: 50, color: "rgba(231, 76, 60, 0.8)", type: "ghost"
        };

        const inst = JSON.parse(JSON.stringify(template));
        inst.maxHp = inst.hp; // Ensure Max HP for health bar
        if (isChase()) inst.speed = chaseSpeed();

        // Assign Name
        const ghostName = inst.displayName || "Player Snr";
        inst.lore = {
            displayName: ghostName,
            fullName: ghostName,
            nickname: "The Departed",
            title: ghostName
        };

        // Spawn Location   
        if (Globals.ghostEntry) {
            // Spawn at the door the player entered
            inst.x = Globals.ghostEntry.x;
            inst.y = Globals.ghostEntry.y;
            // Give it some momentum into the room
            inst.vx = Globals.ghostEntry.vx || 0;
            inst.vy = Globals.ghostEntry.vy || 0;
            Globals.ghostEntry = null; // Consume
        } else {
            // Default: Spawn away from player
            // Simple: Opposite corner or random edge
            if (Math.random() > 0.5) {
                inst.x = Globals.player.x > Globals.canvas.width / 2 ? 50 : Globals.canvas.width - 50;
                inst.y = Math.random() * Globals.canvas.height;
            } else {
                inst.x = Math.random() * Globals.canvas.width;
                inst.y = Globals.player.y > Globals.canvas.height / 2 ? 50 : Globals.canvas.height - 50;
            }
        }

        inst.frozen = false; // active immediately
        inst.invulnerable = false; // Ghost is killable? Or maybe super tanky (high HP in json)

        // Ghost specific: pass through walls? (Needs logic update in updateEnemies if so)
        // For now, standard movement

        inst.spawnTime = now; // Track when ghost appeared
        Globals.enemies.push(inst);
        SFX.ghost(); // Spooky sound!
    } // End Spawn Check

    if (isChase()) return; // she doesn't shut you in, she runs you down

    // --- ROOM SHRINKING LOGIC & LOCKING ---
    const ghost = Globals.enemies.find(e => e.type === 'ghost' && !e.isDead);
    if (ghost) {
        // Use logic from Game Data (roomGhostTimer)
        const ghostConfig = Globals.gameData.ghost || { roomGhostTimer: 10000 };
        const delay = ghost.cycle || ghostConfig.roomGhostTimer; // (the boss rush finale has a cycle of its own)
        const elapsed = Date.now() - (ghost.spawnTime || 0);

        // 1. LOCK DOORS (after 1 timer cycle)
        if (elapsed > delay) {
            ghost.locksRoom = true;
        } else {
            ghost.locksRoom = false;
        }

        // 2. SHRINK ROOM (after 2 timer cycles)
        if (elapsed > delay * 2) {
            if (!ghost.hasSpokenGhostHealth) {
                // Only speak if we actually have health bar to hide (and it's not already hidden locally)
                if (!ghost.hideHealth) triggerSpeech(ghost, "", "HEALTH BAR BE GONE!!!!", false);

                ghost.hasSpokenGhostHealth = true;
                ghost.hideHealth = true; // Local hide, do not modify Global Config
            }

            // Shrink the room!
            const maxShrink = (Globals.canvas.width / 2) - 60; // Leave a 120px box
            if (Globals.roomShrinkSize < maxShrink) {
                Globals.roomShrinkSize += 0.1; // Slow creep
            }
        }

        // 3. GLANCE AT SECRET DOORS
        // Check if there are any hidden doors in this room
        const doors = Globals.roomData.doors || {};
        const hiddenDoors = Object.entries(doors).filter(([dir, d]) => d.active && d.hidden);

        if (hiddenDoors.length > 0) {
            // Chance to glance
            if (!ghost.glanceTimer) ghost.glanceTimer = Date.now() + 2000 + Math.random() * 3000;

            if (Date.now() > ghost.glanceTimer) {
                // Pick a target door
                const [dir, targetDoor] = hiddenDoors[Math.floor(Math.random() * hiddenDoors.length)];

                // Calculate target point
                let tx = targetDoor.x ?? Globals.canvas.width / 2;
                let ty = targetDoor.y ?? Globals.canvas.height / 2;
                if (dir === 'top') ty = 0;
                if (dir === 'bottom') ty = Globals.canvas.height;
                if (dir === 'left') tx = 0;
                if (dir === 'right') tx = Globals.canvas.width;

                // Set Glance State
                ghost.glanceTarget = { x: tx, y: ty };
                ghost.glanceEndTime = Date.now() + 1000; // Look for 1s

                // Reset Timer
                ghost.glanceTimer = Date.now() + 3000 + Math.random() * 5000;
                // log("Ghost glancing at secret door:", dir);
            }
        }
    } else {
        openWalls();
    }
}

// A hexagonal portal set in the floor: pulsing rings with a swirl that winds up as a spawn gets close
function drawSpawnPad(ctx, en) {
    const t = Date.now() / 1000;
    const interval = en.spawner.spawnInterval || 3000;
    const charge = en.nextSpawnAt ? Math.max(0, Math.min(1, 1 - (en.nextSpawnAt - Date.now()) / interval)) : 0;
    const hex = (r, rot) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) ctx.lineTo(en.x + Math.cos(rot + i * Math.PI / 3) * r, en.y + Math.sin(rot + i * Math.PI / 3) * r);
        ctx.closePath();
    };
    const tint = ctx.fillStyle; // the hit flash / frozen colour, or the pad's own
    ctx.save();
    hex(en.size, 0);
    ctx.fillStyle = '#0d0716';
    ctx.fill();
    ctx.strokeStyle = tint;
    ctx.shadowColor = en.color;
    ctx.shadowBlur = 10 + 15 * charge;
    ctx.lineWidth = 4;
    ctx.stroke();
    hex(en.size * (0.72 + 0.05 * Math.sin(t * 4)), t * 0.6);
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
            const k = i / 16, a = arm * Math.PI * 2 / 3 + k * 3.5 - t * (2 + 3 * charge);
            ctx.lineTo(en.x + Math.cos(a) * k * en.size * 0.6, en.y + Math.sin(a) * k * en.size * 0.6);
        }
        ctx.stroke();
    }
    ctx.restore();
}

// Enemy JSON "wear": what it has on. "bow" (Mother Brood), "tophat" (Mr Brood: a top hat and a moustache)
function drawWear(ctx, en, x, y, size) {
    if (!en.wear || en.isDead && !en.onShow && en.deathTimer < 10) return;
    ctx.save();
    ctx.lineJoin = 'round';
    if (en.wear === 'bow') {
        const cx = x + size * 0.45, cy = y - size * 0.85, s = Math.max(7, size * 0.55);
        ctx.fillStyle = '#ff6fb5';
        ctx.strokeStyle = '#8e1c55';
        ctx.lineWidth = Math.max(1.5, s * 0.12);
        for (const side of [-1, 1]) { // the two loops
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + side * s, cy - s * 0.6);
            ctx.quadraticCurveTo(cx + side * s * 1.2, cy, cx + side * s, cy + s * 0.6);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        }
        ctx.beginPath(); // the knot
        ctx.arc(cx, cy, s * 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    } else if (en.wear === 'tophat') {
        const w = size * 1.25, h = size * 0.95, brimY = y - size * 0.82;
        ctx.fillStyle = '#16161c';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 2;
        ctx.fillRect(x - w * 0.36, brimY - h, w * 0.72, h); // the crown
        ctx.fillStyle = '#8e1c1c';
        ctx.fillRect(x - w * 0.36, brimY - h * 0.32, w * 0.72, h * 0.18); // the band
        ctx.fillStyle = '#16161c';
        ctx.beginPath(); // the brim
        ctx.ellipse(x, brimY, w * 0.62, size * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2b1a12'; // the moustache, curled at both ends
        ctx.lineWidth = Math.max(2, size * 0.12);
        ctx.lineCap = 'round';
        const my = y + size * 0.5, mw = size * 0.55;
        ctx.beginPath();
        ctx.moveTo(x, my);
        ctx.quadraticCurveTo(x - mw * 0.5, my + size * 0.18, x - mw, my - size * 0.08);
        ctx.moveTo(x, my);
        ctx.quadraticCurveTo(x + mw * 0.5, my + size * 0.18, x + mw, my - size * 0.08);
        ctx.stroke();
    }
    ctx.restore();
}

// A pink heart over an enemy's head for a while (the pacifier bomb, the pacifier's bubbles): it bobs, then fades
export function drawHeart(en) {
    const left = (en.heartUntil || 0) - Date.now();
    if (left <= 0 || en.isDead) return;
    const ctx = Globals.ctx, t = Date.now() / 200;
    const x = en.x, y = en.y - (en.size || 15) - 14 + Math.sin(t) * 3, r = 5;
    ctx.save();
    ctx.globalAlpha = Math.min(1, left / 600);
    ctx.fillStyle = '#ff6fa8';
    ctx.beginPath();
    ctx.moveTo(x, y + r * 1.4);
    ctx.bezierCurveTo(x - r * 2.2, y - r * 0.2, x - r * 0.9, y - r * 1.9, x, y - r * 0.6);
    ctx.bezierCurveTo(x + r * 0.9, y - r * 1.9, x + r * 2.2, y - r * 0.2, x, y + r * 1.4);
    ctx.fill();
    ctx.restore();
}

export function drawEnemies() {

    // Helper for 3D/Shape Drawing
    const drawEnemyShape = (ctx, en, x, y, size) => {
        const shape = en.shape || "circle";
        const isGhost = en.type === 'ghost' || (en.isStatDisplay && !en.needsKill);

        ctx.beginPath();
        if (shape === "square") {
            if (isGhost) {
                // Square with wavy feet
                ctx.moveTo(x - size, y + size); // Bottom Left
                ctx.lineTo(x - size, y - size); // Top Left
                ctx.lineTo(x + size, y - size); // Top Right
                ctx.lineTo(x + size, y + size); // Bottom Right
                // Waves (R -> L)
                const width = size * 2;
                const waves = 3;
                const waveWidth = width / waves;
                for (let i = 1; i <= waves; i++) {
                    const waveX = (x + size) - (waveWidth * i);
                    const waveY = (y + size);
                    const cX = (x + size) - (waveWidth * (i - 0.5));
                    const cY = waveY - (size * 0.3);
                    ctx.quadraticCurveTo(cX, cY, waveX, waveY);
                }
                ctx.closePath();
            } else {
                ctx.rect(x - size, y - size, size * 2, size * 2);
            }
        } else if (shape === "triangle") {
            if (isGhost) {
                ctx.moveTo(x, y - size); // Top
                ctx.lineTo(x + size, y + size); // Bottom Right
                // Waves
                const width = size * 2;
                const waves = 3;
                const waveWidth = width / waves;
                for (let i = 1; i <= waves; i++) {
                    const waveX = (x + size) - (waveWidth * i);
                    const waveY = (y + size);
                    const cX = (x + size) - (waveWidth * (i - 0.5));
                    const cY = waveY - (size * 0.3);
                    ctx.quadraticCurveTo(cX, cY, waveX, waveY);
                }
                ctx.closePath();
            } else {
                ctx.moveTo(x, y - size);
                ctx.lineTo(x + size, y + size);
                ctx.lineTo(x - size, y + size);
                ctx.closePath();
            }
        } else if (shape === "star") {
            const spikes = 5;
            const outerRadius = size;
            const innerRadius = size / 2;
            let rot = Math.PI / 2 * 3;
            let step = Math.PI / spikes;

            if (isGhost) {
                ctx.moveTo(x, y - outerRadius);
                // i = 0
                ctx.lineTo(x + Math.cos(rot) * outerRadius, y + Math.sin(rot) * outerRadius); rot += step;
                ctx.lineTo(x + Math.cos(rot) * innerRadius, y + Math.sin(rot) * innerRadius); rot += step;
                // i = 1
                ctx.lineTo(x + Math.cos(rot) * outerRadius, y + Math.sin(rot) * outerRadius); rot += step;
                ctx.lineTo(x + Math.cos(rot) * innerRadius, y + Math.sin(rot) * innerRadius); rot += step;

                // SKIRT
                ctx.lineTo(x + size, y + size);
                const waves = 3;
                const waveWidth = (size * 2) / waves;
                for (let j = 1; j <= waves; j++) {
                    const waveX = (x + size) - (waveWidth * j);
                    const waveY = (y + size);
                    const cX = (x + size) - (waveWidth * (j - 0.5));
                    const cY = waveY - (size * 0.3);
                    ctx.quadraticCurveTo(cX, cY, waveX, waveY);
                }

                // Resume at i = 3 inner (skip bottom points)
                rot = Math.PI / 2 * 3 + step * 7;
                ctx.lineTo(x + Math.cos(rot) * innerRadius, y + Math.sin(rot) * innerRadius); rot += step;
                // i = 4
                ctx.lineTo(x + Math.cos(rot) * outerRadius, y + Math.sin(rot) * outerRadius); rot += step;
                ctx.lineTo(x + Math.cos(rot) * innerRadius, y + Math.sin(rot) * innerRadius);
                ctx.closePath();
            } else {
                ctx.moveTo(x, y - outerRadius);
                for (let i = 0; i < spikes; i++) {
                    let px = x + Math.cos(rot) * outerRadius;
                    let py = y + Math.sin(rot) * outerRadius;
                    ctx.lineTo(px, py);
                    rot += step;
                    px = x + Math.cos(rot) * innerRadius;
                    py = y + Math.sin(rot) * innerRadius;
                    ctx.lineTo(px, py);
                    rot += step;
                }
                ctx.lineTo(x, y - outerRadius);
                ctx.closePath();
            }
        } else if (shape === "hexagon" || shape === "pentagon") {
            const sides = shape === "hexagon" ? 6 : 5;
            const angleStep = (Math.PI * 2) / sides;
            const startAngle = -Math.PI / 2;

            if (isGhost) {
                ctx.moveTo(x + size * Math.cos(startAngle), y + size * Math.sin(startAngle));
                if (sides === 5) {
                    ctx.lineTo(x + size * Math.cos(startAngle + 1 * angleStep), y + size * Math.sin(startAngle + 1 * angleStep));
                } else {
                    ctx.lineTo(x + size * Math.cos(startAngle + 1 * angleStep), y + size * Math.sin(startAngle + 1 * angleStep));
                    ctx.lineTo(x + size * Math.cos(startAngle + 2 * angleStep), y + size * Math.sin(startAngle + 2 * angleStep));
                }

                // SKIRT
                ctx.lineTo(x + size, y + size);
                const waves = 3;
                const waveWidth = (size * 2) / waves;
                for (let j = 1; j <= waves; j++) {
                    const waveX = (x + size) - (waveWidth * j);
                    const waveY = (y + size);
                    const cX = (x + size) - (waveWidth * (j - 0.5));
                    const cY = waveY - (size * 0.3);
                    ctx.quadraticCurveTo(cX, cY, waveX, waveY);
                }

                if (sides === 5) {
                    ctx.lineTo(x + size * Math.cos(startAngle + 4 * angleStep), y + size * Math.sin(startAngle + 4 * angleStep));
                } else {
                    ctx.lineTo(x + size * Math.cos(startAngle + 4 * angleStep), y + size * Math.sin(startAngle + 4 * angleStep));
                    ctx.lineTo(x + size * Math.cos(startAngle + 5 * angleStep), y + size * Math.sin(startAngle + 5 * angleStep));
                }
                ctx.closePath();
            } else {
                ctx.moveTo(x + size * Math.cos(startAngle), y + size * Math.sin(startAngle));
                for (let i = 1; i <= sides; i++) {
                    const angle = startAngle + i * angleStep;
                    ctx.lineTo(x + size * Math.cos(angle), y + size * Math.sin(angle));
                }
                ctx.closePath();
            }
        } else if (shape === "diamond") {
            if (isGhost) {
                ctx.moveTo(x, y - size); // Top
                ctx.lineTo(x + size, y); // Right
                // Skirt
                ctx.lineTo(x + size, y + size);
                const waves = 3;
                const waveWidth = (size * 2) / waves;
                for (let j = 1; j <= waves; j++) {
                    const waveX = (x + size) - (waveWidth * j);
                    const waveY = (y + size);
                    const cX = (x + size) - (waveWidth * (j - 0.5));
                    const cY = waveY - (size * 0.3);
                    ctx.quadraticCurveTo(cX, cY, waveX, waveY);
                }
                ctx.lineTo(x - size, y); // Left
                ctx.closePath();
            } else {
                ctx.moveTo(x, y - size);
                ctx.lineTo(x + size, y);
                ctx.lineTo(x, y + size);
                ctx.lineTo(x - size, y);
                ctx.closePath();
            }
        } else if (shape === "rectangle") {
            const w = en.w || size, h = en.h || size * 2;
            ctx.rect(x - w / 2, y - h / 2, w, h);
        } else if (shape === "wall") {
            // A bar along en.aim: Vertigo's walls and blades (Bosses.js)
            const l = (en.w || size * 2) / 2, t = (en.h || size) / 2, c = Math.cos(en.aim || 0), s = Math.sin(en.aim || 0);
            [[-l, -t], [l, -t], [l, t], [-l, t]].forEach(([px, py]) => ctx.lineTo(x + px * c - py * s, y + px * s + py * c));
            ctx.closePath();
        } else if (shape === "cannon") {
            // A barrel pointing along en.aim, with a fat muzzle
            const l = en.w / 2, t = en.h / 2, c = Math.cos(en.aim || 0), s = Math.sin(en.aim || 0);
            [[-l, -t], [l * 0.6, -t], [l * 0.6, -t * 1.5], [l, -t * 1.5], [l, t * 1.5], [l * 0.6, t * 1.5], [l * 0.6, t], [-l, t]]
                .forEach(([px, py]) => ctx.lineTo(x + px * c - py * s, y + px * s + py * c));
            ctx.closePath();
        } else if (en.type === 'ghost' || en.type === 'ghost_trophy' || (isGhost && (shape === 'circle' || !shape))) {
            const r = size;
            const h = r * 0.8;
            ctx.arc(x, y - (r * 0.2), r, Math.PI, 0);
            ctx.lineTo(x + r, y + h);
            const waves = 3;
            const waveWidth = (r * 2) / waves;
            for (let i = 1; i <= waves; i++) {
                const waveX = (x + r) - (waveWidth * i);
                const waveY = (y + h);
                const cX = (x + r) - (waveWidth * (i - 0.5));
                const cY = waveY - (r * 0.3);
                ctx.quadraticCurveTo(cX, cY, waveX, waveY);
            }
            ctx.closePath();
        } else {
            ctx.arc(x, y, size, 0, Math.PI * 2);
        }
    };

    const isGlobal3D = glassesOn();

    // Spawn pads are on the floor, under everyone else
    const drawOrder = [...Globals.enemies].sort((a, b) => !!b.spawner - !!a.spawner || (inTrophyRoom() ? b.size - a.size : 0)); // (big trophies behind small ones)
    // A packed trophy room: without the glow you can tell them apart, and it runs smoothly
    const packed = drawOrder.filter(en => en.isStatDisplay).length > 30;
    drawOrder.forEach(en => {
        Globals.ctx.save();
        // (not a pad on the floor, a trophy, a wall, or a boss put together out of parts)
        const bigger = !en.spawner && !en.isStatDisplay && !en.needsKill && !en.partsId && !en.partOf && !['wall', 'rectangle', 'cannon'].includes(en.shape);
        if (bigger) drawBigger(Globals.ctx, en);

        // --- GLANCE LOGIC (Enhanced for Obviousness) ---
        // Frequent glances: every 0.5s - 2.5s
        if (!en.glanceTimer) en.glanceTimer = Date.now() + 2000 + Math.random() * 5000;

        if (Date.now() > en.glanceTimer) {
            const doors = Globals.roomData.doors || {};
            const hiddenDoors = Object.entries(doors).filter(([dir, d]) => d.active && d.hidden);

            if (hiddenDoors.length > 0) {
                const [dir, targetDoor] = hiddenDoors[Math.floor(Math.random() * hiddenDoors.length)];
                let tx = targetDoor.x ?? Globals.canvas.width / 2;
                let ty = targetDoor.y ?? Globals.canvas.height / 2;
                if (dir === 'top') ty = 0;
                if (dir === 'bottom') ty = Globals.canvas.height;
                if (dir === 'left') tx = 0;
                if (dir === 'right') tx = Globals.canvas.width;

                en.glanceTarget = { x: tx, y: ty };
                // Long Look: 2s
                en.glanceEndTime = Date.now() + 2000;
            }
            // Short Cooldown: 1s - 3s
            en.glanceTimer = Date.now() + 1000 + Math.random() * 2000;
        }

        // GHOST EFFECTS
        let bounceY = 0;
        let sizeMod = 0;

        // PICTURE FRAME (Unkilled in Trophy Room)
        if (en.needsKill) {
            Globals.ctx.save();
            Globals.ctx.strokeStyle = "#f1c40f"; // Gold Frame
            Globals.ctx.lineWidth = 5;
            Globals.ctx.strokeRect(en.x - en.size - 10, en.y - en.size - 10, (en.size * 2) + 20, (en.size * 2) + 20);
            Globals.ctx.restore();
        }

        if (en.type === 'ghost' || (en.isStatDisplay && !en.needsKill)) {
            // Ectoplasmic Wobble
            const time = Date.now() / 200;
            bounceY = Math.sin(time) * 5; // Float up and down
            sizeMod = Math.cos(time) * 2; // Pulse size slightly

            // Translucency (Base 0.8 for better visibility)
            const baseAlpha = 0.8;
            Globals.ctx.globalAlpha = en.isDead ? (en.deathTimer / 30) * baseAlpha : baseAlpha;
            if (!packed) {
                Globals.ctx.globalCompositeOperation = "screen"; // Additive glow

                // Ghostly Glow/Shadow
                Globals.ctx.shadowBlur = 35;
                Globals.ctx.shadowColor = en.color || "white";
            }
        } else {
            // Standard Death Fade
            if (en.isDead) Globals.ctx.globalAlpha = en.deathTimer / 30;
            else if (en.decoy) Globals.ctx.globalAlpha = 0.75; // look closely
        }

        // Visual Feedback: White for hit, Blue for frozen, Red for normal
        // Improved: Use invulColour if frozen/invulnerable
        const iced = en.iced && en.frozen && !en.invulnerable; // frozen by a shot, and still hurtable
        if (en.hitTimer > 0) {
            // (an iced one flashes its own colour, so a hit shows against the ice)
            Globals.ctx.fillStyle = iced ? (en.color || "#e74c3c") : (en.invulColour || "white");
            en.hitTimer--; // Countdown the hit flash
        } else if (iced) {
            Globals.ctx.fillStyle = "#7fd3f7"; // ice blue: not the white of "can't be hurt"
        } else if (en.frozen || en.invulnerable) {
            Globals.ctx.fillStyle = en.invulColour || "#85c1e9"; // Use invulColour (white) if set, else fallback
        } else {
            Globals.ctx.fillStyle = en.color || "#e74c3c";
        }



        // DRAWING SHAPE
        const size = Math.max(1, en.size + sizeMod); // (a tiny enemy pulsing must not go below nothing)
        const currentY = en.y + bounceY;

        // A gun barrel (one for each shot in its fan) pointing at you, under the body, like yours
        if (en.gun && !en.spawner && en.shape !== 'cannon' && !en.isDead && en.type !== 'ghost') {
            const n = Math.min(en.gunConfig?.Bullet?.number || 1, 8), fan = en.gunConfig?.Bullet?.spreadRate || 0.2;
            const aim = Math.atan2(Globals.player.y - currentY, Globals.player.x - en.x);
            const fill = Globals.ctx.fillStyle;
            Globals.ctx.fillStyle = '#555';
            for (let k = 0; k < n; k++) {
                Globals.ctx.save();
                Globals.ctx.translate(en.x, currentY);
                Globals.ctx.rotate(aim + (n > 1 ? (k - (n - 1) / 2) * fan : 0));
                Globals.ctx.fillRect(0, -Math.max(3, size * 0.2), size + 10, Math.max(6, size * 0.4));
                Globals.ctx.restore();
            }
            Globals.ctx.fillStyle = fill;
        }

        // 3D Effect (Extrusion)
        if (!en.spawner && (en["3d"] || isGlobal3D)) {
            drawSides(Globals.ctx, c => drawEnemyShape(c, en, en.x, currentY, size), Globals.ctx.fillStyle, 20, { on: true });
        }

        // Main Shape
        if (en.spawner) drawSpawnPad(Globals.ctx, en);
        else {
            drawEnemyShape(Globals.ctx, en, en.x, currentY, size);
            Globals.ctx.fill();
        }

        // RESTORED: Original Ghost Eyes (Large Black) - Now with Glance
        if (en.type === 'ghost' || en.type === 'ghost_trophy') {
            Globals.ctx.save(); // Save context for ghost eyes
            Globals.ctx.globalCompositeOperation = "source-over"; // Reset blend mode
            Globals.ctx.globalAlpha = 1.0; // Reset alpha to fully opaque
            Globals.ctx.fillStyle = "black";

            const eyeSize = en.size * 0.3;
            const eyeXOffset = en.size * 0.4;
            const lookDist = en.size * 0.15; // How far eyes track player

            // Calculate Look Vector
            const dx = Globals.player.x - en.x;
            const dy = Globals.player.y - en.y;

            const d = Math.hypot(dx, dy);
            let lx = 0, ly = 0;
            if (d > 0) { lx = (dx / d) * lookDist; ly = (dy / d) * lookDist; }

            // Left Eye
            Globals.ctx.beginPath();
            Globals.ctx.arc(en.x - eyeXOffset + lx, en.y + bounceY + ly, eyeSize, 0, Math.PI * 2);
            Globals.ctx.fill();

            // Right Eye
            Globals.ctx.beginPath();
            Globals.ctx.arc(en.x + eyeXOffset + lx, en.y + bounceY + ly, eyeSize, 0, Math.PI * 2);
            Globals.ctx.fill();

            Globals.ctx.restore();
        }

        Globals.ctx.restore(); // the body is done: names, bars and speech start clean
        Globals.ctx.save();
        if (bigger) drawBigger(Globals.ctx, en);

        // Draw Name, once that is unlocked
        if (Globals.gameData.showEnemyName && !en.isStatDisplay && en.lore && en.lore.displayName && !en.isDead) {
            Globals.ctx.save(); // Isolate text styles
            Globals.ctx.textAlign = "center";
            Globals.ctx.textBaseline = "bottom";
            Globals.ctx.fillStyle = "rgba(255, 255, 255, 0.7)";
            Globals.ctx.font = "10px monospace";
            Globals.ctx.fillText(en.lore.displayName, en.x, en.y - en.size - 5);
            Globals.ctx.restore();
        }

        // DRAW HEALTH BAR, use ShowGhost health to draw the ghost
        // DRAW HEALTH BAR

        // STAT DISPLAY (Trophy Room)
        // STAT DISPLAY (Trophy Room)
        if (en.isStatDisplay) {
            Globals.ctx.save();
            Globals.ctx.fillStyle = "#f1c40f";
            Globals.ctx.textAlign = "center";
            Globals.ctx.font = "bold 14px monospace";
            Globals.ctx.shadowColor = "black";
            Globals.ctx.shadowBlur = packed ? 0 : 2;

            // Name and variant above, kills below, shrunk to fit the trophy's grid cell
            const fs = en.labelFont || 10;
            const fit = (text, font) => {
                Globals.ctx.font = font;
                let t = String(text).toUpperCase();
                const maxW = en.labelWidth || 200;
                while (t.length > 3 && Globals.ctx.measureText(t).width > maxW) t = t.slice(0, -2) + '…';
                return t;
            };
            // Slide a label sideways if it would run off the edge of the room
            const label = (text, ly) => {
                const half = Globals.ctx.measureText(text).width / 2 + 4;
                Globals.ctx.fillText(text, Math.max(half, Math.min(Globals.canvas.width - half, en.x)), ly);
            };
            if (en.displayInfo) {
                const name = fit(en.displayInfo, `bold ${fs}px monospace`);
                label(name, en.y - en.size - 6 - (en.displayDetail ? fs + 1 : 0));
            }
            if (en.displayDetail) {
                Globals.ctx.fillStyle = "#bdc3c7";
                const detail = fit(en.displayDetail, `${fs}px monospace`);
                label(detail, en.y - en.size - 6);
                Globals.ctx.fillStyle = "#f1c40f";
            }

            const maxKills = en.maxKills ?? maxKillsFor('normal');
            const kills = fit(`${en.killCount} / ${maxKills}`, `bold ${fs}px monospace`);
            label(kills, en.y + en.size + fs + 2);
            Globals.ctx.restore();
            // Skip Health Bar
        } else if (Globals.gameData.showEnemyHealth !== false && !en.isDead && en.maxHp > 0 && en.hp <= en.maxHp) {
            let skipDraw = false;

            if (en.decoy || (en.type !== 'ghost' && en.hideHealth)) skipDraw = true;

            // Ghost specific logic
            if (en.type === 'ghost') {
                // If globally disabled OR locally hidden (by lock)
                if (Globals.gameData.showGhostHealth === false || en.hideHealth) {
                    skipDraw = true;
                    // Trigger Speech if it happens during lock event?
                    // No, logic handles speech. Drawing just stops here.
                }
            }

            if (!skipDraw) {
                const barWidth = 30;
                const barHeight = 4;
                const yOffset = en.size + 10; // Below enemy
                const pct = Math.max(0, en.hp / en.maxHp);

                Globals.ctx.save();
                Globals.ctx.fillStyle = "rgba(0,0,0,0.5)";
                Globals.ctx.fillRect(en.x - barWidth / 2, en.y + yOffset, barWidth, barHeight);

                Globals.ctx.fillStyle = pct > 0.5 ? "#2ecc71" : (pct > 0.25 ? "#f1c40f" : "#e74c3c");
                Globals.ctx.fillRect(en.x - barWidth / 2, en.y + yOffset, barWidth * pct, barHeight);
                Globals.ctx.restore();
            }
        }

        // DRAW SPEECH BUBBLE
        if (en.speech && en.speech.timer > 0) {
            Globals.ctx.save();
            Globals.ctx.font = "bold 12px sans-serif";
            const text = en.speech.text;
            const textMetrics = Globals.ctx.measureText(text);
            const w = textMetrics.width + 10;
            const h = 20;
            const bX = en.x;
            const bY = en.y - en.size - 25 - (bounceY || 0); // Above name

            // Bubble Background
            Globals.ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
            Globals.ctx.strokeStyle = en.speech.color || "white";
            Globals.ctx.lineWidth = 1;

            // Rounded Rect
            Globals.ctx.beginPath();
            Globals.ctx.roundRect(bX - w / 2, bY - h, w, h, 5);
            Globals.ctx.fill();
            Globals.ctx.stroke();

            // Text
            Globals.ctx.fillStyle = en.speech.color || "white";
            Globals.ctx.textAlign = "center";
            Globals.ctx.textBaseline = "middle";
            Globals.ctx.fillText(text, bX, bY - h / 2);

            en.speech.timer--;
            Globals.ctx.restore();
        }






        Globals.ctx.fillStyle = "white";
        Globals.ctx.textAlign = "center";
        Globals.ctx.textBaseline = "middle";
        Globals.ctx.font = `bold ${Math.max(10, en.size * 0.8)}px sans-serif`;

        // SKIP TEXT EYES ON GHOST (It has its own eyes) and on a gauntlet (it's a portal)
        // (nor on a body that has a head of its own on: the head has the eyes, until it is shot off)
        const hasHead = en.partsId && Globals.enemies.some(e => e.partOf === en.partsId && e.part === 'head' && !e.isDead);
        if (!en.spawner && !hasHead && en.type !== 'ghost' && en.type !== 'ghost_trophy' && en.shape !== 'rectangle' && en.shape !== 'cannon' && en.shape !== 'wall') {

            // Ensure eye color contrasts with body
            // Simple check: if body is white/very light, use black eyes? 
            // For now, default white, but if body is white (invuln), use black?
            if (en.hitTimer > 0 || en.frozen || en.invulnerable) {
                Globals.ctx.fillStyle = "black";
            }

            let eyes = "- -";

            if (en.frozen || (en.invulnerable && en.freezeEnd && Date.now() < en.freezeEnd)) {
                eyes = "* *";
            } else if (isStunned(en)) {
                eyes = "@ @";
            } else if (en.hitTimer > 0) {
                if (en.lastHitCritical) {
                    eyes = "* !"; // Manga Style
                } else {
                    eyes = "x x";
                }
            } else if (en.mode === 'angry') {
                eyes = "> <";
            }

            // Calculate Eye Offset to look at player OR Glance Target
            let aimDx = Globals.player.x - en.x;
            let aimDy = Globals.player.y - en.y;

            // GLANCE OVERRIDE
            if (en.glanceTarget && Date.now() < en.glanceEndTime) {
                aimDx = en.glanceTarget.x - en.x;
                aimDy = en.glanceTarget.y - en.y;
            }

            const aimDist = Math.hypot(aimDx, aimDy);
            const lookOffset = en.size * 0.3; // How far eyes move
            let eyeX = en.x;
            let eyeY = en.y + bounceY;

            if (aimDist > 0) {
                eyeX += (aimDx / aimDist) * lookOffset;
                eyeY += (aimDy / aimDist) * lookOffset;
            }

            Globals.ctx.fillText(eyes, eyeX, eyeY);
        }
        drawWear(Globals.ctx, en, en.x, en.y + bounceY, en.size);

        drawHeart(en);
        Globals.ctx.restore();
    });

    // TROPHY ROOM UI Overlay

    if (Globals.roomData && (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy') && Globals.trophyCounts) {
        const ctx = Globals.ctx;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px monospace';
        ctx.shadowColor = 'black';
        ctx.shadowBlur = 4;
        ctx.fillText(`COLLECTION: ${Globals.trophyCounts.killed} / ${Globals.trophyCounts.total}`, Globals.canvas.width / 2, 80);
        ctx.font = '12px monospace';
        ctx.fillText("UNIQUE SPECIES ADDED TO MY COLLECTION", Globals.canvas.width / 2, 100);
        ctx.restore();
    }
}
