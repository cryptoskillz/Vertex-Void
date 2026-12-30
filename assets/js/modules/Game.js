import { Globals } from './Globals.js';
import { emit, EVENTS } from './Events.js';
import { STATES, DEBUG_FLAGS, JSON_PATHS, INVENTORY_DEFAULTS } from './Constants.js';
import { log, deepMerge, triggerSpeech, spawnFloatingText } from './Utils.js';
import { SFX, introMusic, unlockAudio, fadeIn, fadeOut } from './Audio.js';
import { handleGlobalInputs } from './Input.js';
import { updateUI, updateWelcomeScreen, showLevelTitle, updateFloatingTexts, getGameStats, updateGameStats, loadGameStats, resetSessionStats, saveGameStats } from './UI.js';
import { renderDebugForm, updateDebugEditor } from './Debug.js';
import { applyDebugVisibility } from './HUD.js';
import { generateLevel } from './Level.js';
import { resolveLoadout, applyLoadout, saveLoadout, forgetRun, startingIds, gunId, bombId, Save, KEYS, getUnlockedIds, saveUnlockedIds, getUnlocks, getUpgrades, claimUpgrades, hardReset } from './Persistence.js';
import { spawnEnemies, updateEnemies, updateBulletsAndShards, spawnRoomRewards, updateBombDropping, updateMovementAndDoors, updateItems, updateRemoteDetonation, updateBombInteraction, updateUse, checkRemoteExplosions, updateBombsPhysics, updateShooting, updateShield, updatePortal, updateGhost } from './Entities.js';
import { spawnChests, updateChests } from './Chests.js';
import { updateRoomFeatures } from './RoomFeatures.js';
import { updateFinale } from './RushFinale.js';
import { spawnSwitches, updateSwitches, onUpgradeSwitch } from './Switches.js';
import { draw } from './Render.js';
import * as Curtain from './Curtain.js';
import { isChase } from './Chase.js';
import { updateRoomTransitions, isRoomLocked, updateRoomLock } from './Rooms.js';
import { updatePuzzles, puzzleWantsSpace, updateBoxedIn, resetPuzzleRun } from './Puzzles.js';
import { handleUnlocks, saveUnlockOverride } from './Unlocks.js';
import { updateObstacles } from './Obstacles.js';
import { spawnStartItems, trySecondChance, offerTools } from './Perks.js';
import { updateModifier, endModifier } from './ModifierEffects.js';

// Placeholders for functions to be appended
// Prevent accidental tab closure
window.addEventListener('beforeunload', (e) => {
    Globals.keys = {};
    e.preventDefault();
    e.returnValue = '';
});

// Game.js used to hold the code in the modules below as well. They are re-exported here
// so existing `from './Game.js'` imports keep working.
export * from './Render.js';
export * from './Rooms.js';
export * from './Unlocks.js';
export * from './Bank.js';

// --- Game setup, the update loop, game over/menu, restarts and new runs ---

export async function initGame(isRestart = false, nextLevel = null, keepStats = false) {

    // 0. Force Audio Resume (Must be first, to catch user interaction)
    if (Globals.audioCtx && Globals.audioCtx.state === 'suspended') {
        Globals.audioCtx.resume().catch(e => console.warn('Audio auto-resume blocked by browser:', e.message));
        unlockAudio();
    }

    Globals.isRestart = isRestart; // Track global state for startGame logic
    Globals.isLevelTransition = !!nextLevel; // Track level transition

    // Show Loading Immediately for transitions to hide empty room flash
    const loadingEl = document.getElementById('loading');
    if (loadingEl && Globals.isLevelTransition) loadingEl.style.display = 'flex';

    if (Globals.isInitializing) return;
    if (isRestart || nextLevel) Curtain.close(); // the old room stays hidden until the new one is drawn
    Globals.isInitializing = true;

    // Stats Init
    if (!keepStats) {
        loadGameStats();
        resetSessionStats();
    }

    // Reset Ghost Trap State
    Globals.ghostTrapActive = false;
    // Music Reset handled in startGame or updateRoomLock if state persists?
    // Force music reset if coming from Ghost Trap
    if (introMusic && introMusic.src.includes('ghost')) {
        introMusic.src = Globals.gameData.introMusic;
        if (!introMusic.paused) introMusic.play().catch(() => { });
    }

    log("TRACER: initGame Start. isRestart=", isRestart);

    // SEED INITIALIZATION
    if (!nextLevel) { // Only change seed state on new run or restart
        if (isRestart) {
            // Restart: Use the SAME seed again (Deterministic Replay)
            if (Globals.seed !== null) Globals.setSeed(Globals.seed);
        } else {
            // New Game: Generate Random Seed (unless provided in URL/Input later)
            // Check URL for seed
            const params = new URLSearchParams(window.location.search);
            const urlSeed = params.get('seed');
            if (urlSeed) {
                Globals.setSeed(urlSeed);
            } else {
                // Random new seed
                const newSeed = Math.floor(Math.random() * 999999);
                Globals.setSeed(newSeed);
            }
        }
    }

    // FIX: Enforce Base State on Fresh Run (Reload/Restart)
    // Removed redundant resetWeaponState here. Weapon wiping is strictly handled by
    // newRun, restartGame, or the isRestart block further down.

    // KILL ZOMBIE AUDIO (Fix for duplicate music glitch)
    // If a legacy window.introMusic exists and is playing, stop it.
    if (window.introMusic && typeof window.introMusic.pause === 'function') {
        window.introMusic.pause();
        window.introMusic = null;
    }

    // Debug panel setup moved after config load


    // Initialize Music Source
    if (introMusic && Globals.gameData.introMusic) {
        // Only valid if src works (check valid path)
        const target = Globals.gameData.introMusic;
        // Avoid resetting if already playing same track (via relative check)
        // new Audio() src is empty initially.
        if (!introMusic.src || !introMusic.src.includes(target.split('/').pop())) {
            introMusic.src = target;
            log("Initialized Music Source:", target);
        }
    }

    Globals.gameState = STATES.START; // Always reset to START first, let startGame() transition to PLAY
    if (Globals.elements.overlay) Globals.elements.overlay.style.display = 'none';
    if (Globals.elements.welcome) Globals.elements.welcome.style.display = 'none';

    // Initial UI State
    /*
    replace by update UI
    if (Globals.elements.ui) {
        Globals.elements.ui.style.display = 'flex'; // Always keep flex container for layout
        const unlockedIds = getUnlockedIds();
        const statsPanel = document.getElementById('stats-panel');
        if (statsPanel) {
            const hasStats = Globals.gameData.showStatsPanel || unlockedIds.includes('statsPanel');
            statsPanel.style.display = hasStats ? 'block' : 'none';
        }

        const mapCanvas = document.getElementById('minimapCanvas');
        if (mapCanvas) {
            const hasMap = Globals.gameData.showMinimap || unlockedIds.includes('minimap');
            mapCanvas.style.display = hasMap ? 'block' : 'none';
        }
    }
    */
    Globals.bullets = [];
    Globals.bombs = [];
    Globals.particles = [];
    Globals.enemies = [];
    Globals.switches = [];
    if (Globals.portal) {
        Globals.portal.active = false;
        Globals.portal.finished = false;
        Globals.portal.scrapping = false;
        Globals.portal.transitioning = false;
    }

    // Room debug display setup moved after config load

    // Preserved Stats for Next Level
    let savedPlayerStats = null;
    log(`initGame called. isRestart=${isRestart}, keepStats=${keepStats}, gun=${gunId()}, bomb=${bombId()}`);

    if (keepStats && Globals.player) {
        // Deep Clone to preserve ALL properties (items, modifiers, etc.)
        savedPlayerStats = JSON.parse(JSON.stringify(Globals.player));

        // Remove volatile runtime state
        delete savedPlayerStats.x;
        delete savedPlayerStats.y;
        delete savedPlayerStats.vx;
        delete savedPlayerStats.vy;
        delete savedPlayerStats.roomX;
        delete savedPlayerStats.roomY;
        delete savedPlayerStats.invulnUntil;
        delete savedPlayerStats.frozen;

        // FIXED: If preserving stats but player is DEAD (restarting from game over), revive them.
        if (savedPlayerStats.hp <= 0) {
            savedPlayerStats.hp = savedPlayerStats.maxHp || 3;
            log("Revived Player HP for kept-stats restart");
        }

        log("Saved Complete Player State");
    }

    if (!savedPlayerStats) {
        Globals.player.hp = 3;
        Globals.player.speed = 4;
        Globals.player.inventory.keys = 0;
        Globals.player.inventory.bombs = 0; // Ensure bombs reset too if not kept
        Globals.perfectStreak = 0; // Reset streak ONLY on fresh start
        Globals.pacifistStreak = 0;
    }
    // Always reset pos
    Globals.player.x = 300;
    Globals.player.y = 200;
    Globals.player.roomX = 0;
    Globals.player.roomY = 0;
    Globals.bulletsInRoom = 0;
    Globals.player.roomY = 0;
    Globals.bulletsInRoom = 0;

    // Only reset Ghost Timer on Fresh Start
    if (!keepStats) {
        Globals.ghostTime = 0; // Accumulated time with ghost (Run)
        // Globals.ghostTimeSurvived must NOT be reset here! It is Lifetime.
        Globals.ghostTimeSessionSurvived = 0;
    }

    Globals.lastUpdate = Date.now(); // For delta time
    Globals.hitsInRoom = 0;
    Globals.killsInRoom = 0;

    // SHARD CURRENCY INIT
    // Red Shards (Permanent)
    const storedRed = Save.str(KEYS.CURRENCY_RED);
    const redVal = storedRed ? parseInt(storedRed) : 0;
    Globals.player.redShards = redVal;

    // KEY FIX: Sync to inventory if it exists (which controls UI now)
    if (Globals.player.inventory) {
        Globals.player.inventory.redShards = redVal;
    }

    // Green Shards (Run-based)
    Globals.player.inventory.greenShards = 0; // Always reset on run start

    Globals.perfectStreak = 0;

    //if (perfectEl) perfectEl.style = 'none';
    Globals.roomStartTime = Date.now();
    Globals.ghostSpawned = false; // Reset Ghost
    Globals.ghostKilled = false;
    Globals.foundUnlocks = []; // Reset found unlocks
    Globals.ghostEntry = null;    // Reset Ghost Entry State
    endModifier();                // Player size, squeeze room walls
    Globals.roomShrinkSize = 0;   // Walls the ghost closed in go back out
    Globals.floatingTexts = [];
    Globals.roomFreezeUntil = 0;  // Reset Freeze Timer
    Globals.bossKilled = false;   // Reset Boss Kill State
    Globals.visitedRooms = {};
    Globals.levelMap = {};

    try {
        // 1. Load Game Config First
        let gData = await fetch(JSON_PATHS.GAME).then(res => res.json()).catch(() => ({ perfectGoal: 3, NoRooms: 11 }));

        // 1b. Load Lore & Speech Data
        try {
            const [lData, sData] = await Promise.all([
                fetch(JSON_PATHS.ENEMIES.LORE_NAMES).then(r => r.json()).catch(() => null),
                fetch(JSON_PATHS.ENEMIES.LORE_SPEECH).then(r => r.json()).catch(() => null)
            ]);
            Globals.loreData = lData;
            Globals.speechData = sData;
            log("Loaded Lore & Speech Data");
        } catch (e) { console.error("Lore/Speech load failed", e); }

        // CHECK UNLOCKS FOR WELCOME SCREEN
        try {
            const unlockedIds = getUnlockedIds();
            if (unlockedIds.includes('welcome')) {
                gData.showWelcome = true;
                log("Welcome Screen Unlocked");
            }
        } catch (e) { }

        // (Weapons are carried over by Persistence.js, see the loadout section below)

        // APPLY SAVED UNLOCK OVERRIDES (Moved here to affect startLevel)
        try {
            const saved = Save.str(KEYS.UNLOCKS);
            if (saved) {
                const overrides = JSON.parse(saved);
                // Target keys might still be old format in storage, so we keep compatibility or just check new
                const targetKeys = [JSON_PATHS.GAME, 'game.json', '/json/game.json'];
                targetKeys.forEach(k => {
                    if (overrides[k]) {
                        log("Applying Unlock Overrides for:", k, overrides[k]);
                        // DEV: Prevent these from being overridden by saves so game.json controls them
                        if (overrides[k].showSpeedyTimer !== undefined) delete overrides[k].showSpeedyTimer;
                        if (overrides[k].showPerfectCount !== undefined) delete overrides[k].showPerfectCount;

                        gData = deepMerge(gData, overrides[k]);
                    }
                });
            }
        } catch (e) {
            console.error("Failed to apply saved unlocks", e);
        }

        // --- CAPTURE UPGRADE ROOM UNLOCK STATE ---
        // Save the global toggle before level configs overwrite the 'upgradeRoom' property with object definitions
        Globals.isUpgradeUnlocked = gData.upgradeRoom === true ||
            getUnlockedIds().some(id => id === 'upgradeRoom' || id === 'game/rooms/upgrade') || // (a boss drop saves its path)
            (getUnlocks()['game.json']?.upgradeRoom === true);

        // 3. Load Level Specific Data
        const storedLevel = Save.str(KEYS.CURRENT_LEVEL);
        let levelFile = nextLevel;

        if (!levelFile) {
            if (isRestart) {
                // Restart: Resume current run or fallback to start
                levelFile = storedLevel || gData.startLevel;
            } else {
                // Fresh Load: ALWAYS use Start Level (Welcome)
                levelFile = gData.startLevel;
                // Fallback only if configured startLevel is missing
                if (!levelFile) levelFile = storedLevel;
            }
            log(`Initiating game. Level File: ${levelFile} (isRestart: ${isRestart}, stored: ${storedLevel}, default: ${gData.startLevel})`);
        }

        if (levelFile) {
            try {
                log("Loading Level:", levelFile);
                // Normalize path to prevent double prefixing
                let normalized = levelFile;
                if (normalized.startsWith('json/')) normalized = normalized.substring(5);
                if (normalized.startsWith('/json/')) normalized = normalized.substring(6);
                if (normalized.startsWith('/')) normalized = normalized.substring(1);

                const url = `${JSON_PATHS.ROOT}${normalized}`;
                const levelRes = await fetch(`${url}`);
                if (levelRes.ok) {
                    // Update Persistence so Restart (0) uses this level
                    Save.set(KEYS.CURRENT_LEVEL, levelFile);


                    const levelData = await levelRes.json();
                    // Set the level name
                    Save.set(KEYS.CURRENT_LEVEL_NAME, levelData.name);

                    // AUTO-DETECT: If this file is a Room (has isBoss), ensure it's set as the bossRoom 
                    // so it gets loaded into templates correctly.
                    if (levelData.isBoss && !levelData.bossRoom) {
                        log("Level file identified as Boss Room. Setting bossRoom to self:", levelFile);
                        levelData.bossRoom = levelFile;
                        // Also force NoRooms to 1? Or let generation handle it?
                        // Usually boss levels are 1 room.
                        if (levelData.NoRooms === undefined) levelData.NoRooms = 1;
                    }

                    // Merge level data into game data (Level overrides Game)
                    gData = { ...gData, ...levelData };
                } else {
                    console.error("Failed to load level file:", gData.startLevel);
                }
            } catch (err) {
                console.error("Error parsing level file:", err);
            }
        }

        // 3. Load Manifests in Parallel (Cached to prevent black screen on restart)
        let manData, mData, itemMan;
        if (!Globals.CACHE) Globals.CACHE = {};

        if (Globals.CACHE.manifests) {
            manData = Globals.CACHE.manifests.manData;
            mData = Globals.CACHE.manifests.mData;
            itemMan = Globals.CACHE.manifests.itemMan;
            log("Using Cached Manifests (Instant Load)");
        } else {
            [manData, mData, itemMan] = await Promise.all([
                fetch(JSON_PATHS.MANIFESTS.PLAYERS).then(res => res.json()),
                fetch(JSON_PATHS.MANIFESTS.ROOMS).then(res => res.json()).catch(() => ({ rooms: [] })),
                fetch(JSON_PATHS.MANIFESTS.ITEMS).then(res => res.json()).catch(() => ({ items: [] }))
            ]);
            Globals.CACHE.manifests = { manData, mData, itemMan };
        }



        Globals.gameData = gData;

        // --- SYNC DEBUG FLAGS FROM CONFIG ---
        if (Globals.gameData.debug) {
            DEBUG_FLAGS.START_BOSS = Globals.gameData.debug.startBoss ?? false;
            DEBUG_FLAGS.PLAYER = Globals.gameData.debug.player ?? true;
            if (Globals.godMode !== undefined) Globals.gameData.debug.godMode = Globals.godMode; // switched with the button
            DEBUG_FLAGS.GODMODE = Globals.gameData.debug.godMode ?? false;
            DEBUG_FLAGS.WINDOW = Globals.gameData.debug.windowEnabled ?? false;
            DEBUG_FLAGS.LOG = Globals.gameData.debug.log ?? false;
        }

        // Initialize Music Source (Now that gameData is loaded & merged)
        // Priority: level.json "music" (if string) > game.json "introMusic" > default
        let musicSrc = Globals.gameData.introMusic;

        // Unlock Status (Check Persistence or Game Config Override)
        const unlockedIds = getUnlockedIds();
        let isMusicEnabled = unlockedIds.includes('music');
        if (Globals.gameData.music === true) isMusicEnabled = true;

        // Capture Level Override (Persistence across Welcome Screen)
        if (typeof Globals.gameData.music === 'string') {
            Globals.levelMusic = Globals.gameData.music;
        } else {
            Globals.levelMusic = null;
        }

        // DEBUG / HOTFIX: Force Level 5 Music if loading Level 5
        try {
            // Check nextLevel argument
            if (nextLevel && typeof nextLevel === 'string' && nextLevel.includes('5.json')) {
                log("HOTFIX: Forcing Level 5 Music");
                Globals.levelMusic = 'assets/music/level_05.mp3';
            }
        } catch (e) { }

        // FORCED WELCOME SCREEN BEHAVIOR
        // 1. Always Use Intro Music (Ignore Level Override)
        if (!isRestart && !nextLevel) {
            musicSrc = Globals.gameData.introMusic; // Force Intro Source
        } else {
            // Normal Gameplay: Respect Level Override if exists
            if (Globals.levelMusic) {
                musicSrc = Globals.levelMusic;
            }
        }

        // The maze lent you its music (Maze.js giveMusic): give it back once you are out of the maze
        if (Globals.musicLoan && !(Globals.gameData.type === 'maze' && nextLevel)) {
            Globals.musicMuted = Globals.musicLoan.muted;
            Globals.musicLoan = null;
        }

        // Apply Enabled State to Global Config (replacing any string override with boolean)
        Globals.gameData.music = isMusicEnabled;

        if (introMusic && musicSrc) {
            // Check if we need to change track (ignoring query parameters)
            const currentFile = introMusic.src ? introMusic.src.split('/').pop().split('?')[0] : "";
            const targetFile = musicSrc.split('/').pop().split('?')[0];


            if (currentFile !== targetFile) {
                log("Switching Music Track:", currentFile, "->", targetFile);
                introMusic.pause();
                introMusic.currentTime = 0;
                introMusic.src = musicSrc;
                introMusic.load();
            }

            // Auto-Play (if enabled)
            if (Globals.gameData.music && !Globals.musicMuted) {
                // Force volume and play if paused or if we just switched
                if (introMusic.paused || currentFile !== targetFile) {
                    if (Globals.audioCtx.state === 'running') {
                        introMusic.volume = 0.4;
                        introMusic.play().catch(e => console.warn("Music Play Blocked", e));
                    } else {
                        log("Music waiting for interaction (AudioCtx suspended)");
                    }
                }
            } else if ((!Globals.gameData.music || Globals.musicMuted) && !introMusic.paused) {
                // Enforce Lock: Stop music if disabled/locked
                fadeOut(introMusic, 500); // Friendly fade out
                log("Music Halted (Locked/Disabled)");
            }
        }

        if (Globals.gameData.debug && Globals.gameData.debug.spawn) {
            DEBUG_FLAGS.SPAWN_ALL_ITEMS = Globals.gameData.debug.spawn.allItems ?? false;
            DEBUG_FLAGS.SPAWN_GUNS = Globals.gameData.debug.spawn.guns ?? false;
            DEBUG_FLAGS.SPAWN_BOMBS = Globals.gameData.debug.spawn.bombs ?? false;
            DEBUG_FLAGS.SPAWN_INVENTORY = Globals.gameData.debug.spawn.inventory ?? false;
            DEBUG_FLAGS.SPAWN_MODS_PLAYER = Globals.gameData.debug.spawn.modsPlayer ?? false;
            DEBUG_FLAGS.SPAWN_MODS_BULLET = Globals.gameData.debug.spawn.modsBullet ?? true;
        }

        // Apply Debug UI state
        // Debug tools keep the on/off you last chose (` key or the DEBUG button), apart from the game HUD
        applyDebugVisibility();
        if (Globals.elements.room) Globals.elements.room.style.display = DEBUG_FLAGS.WINDOW ? 'block' : 'none';

        // Populate Debug Dropdown (Fix)
        updateDebugEditor();

        Globals.roomManifest = mData;

        // LOAD STARTING ITEMS
        // LOAD STARTING ITEMS & UNLOCKS
        Globals.groundItems = [];
        let allItems = [];

        // 1. Manifest Items & Unlock Loading (Cached Check to prevent reload lag)
        if (!Globals.CACHE.itemTemplates) {
            // 1. Manifest Items
            if (itemMan && itemMan.items) {
                log("Loading Items Manifest:", itemMan.items.length);
                const itemPromises = itemMan.items.map(i =>
                    fetch(`${JSON_PATHS.ROOT}rewards/items/${i}.json`)
                        .then(r => r.json())
                        .then(obj => {
                            if (!obj.location) obj.location = `rewards/items/${i}.json`;
                            return obj;
                        })
                        .catch(e => {
                            console.error("Failed to load item:", i, e);
                            return null;
                        })
                );
                const manifestItems = await Promise.all(itemPromises);

                // Avoid duplicates if manifest overlaps with hardcoded or other load steps (though this is the first step)
                // Just concat to allItems (which is empty here)
                allItems = allItems.concat(manifestItems.filter(i => i !== null));
            }

            // 2. Spawnable Unlocks
            let unlockedIds = getUnlockedIds();

            // MIGRATION: 'ui' was renamed to 'statsPanel'
            if (unlockedIds.includes('ui')) {
                unlockedIds = unlockedIds.filter(id => id !== 'ui');
                if (!unlockedIds.includes('statsPanel')) unlockedIds.push('statsPanel');
                saveUnlockedIds(unlockedIds);
                log("Migrated unlock: ui -> statsPanel");
            }
            // Load ALL potential unlocks so they exist for Matrix room testing
            // Standard "drop" logic in Entities.js will filter out locked ones based on localStorage.
            if (true) {
                const unlockManRes = await fetch(`${JSON_PATHS.ROOT}rewards/unlocks/manifest.json`);
                const unlockMan = await unlockManRes.json();
                const allUnlockIds = unlockMan.unlocks || [];

                log(`Loading ${allUnlockIds.length} potential unlocks from manifest...`);

                const unlockPromises = allUnlockIds.map(id =>
                    fetch(`${JSON_PATHS.ROOT}rewards/unlocks/${id}.json`)
                        .then(r => r.json())
                        .then(async data => {
                            if (data.spawnable && data.json) {
                                let item;
                                const path = data.json;

                                // Special Handling for Config Unlocks (game.json / player.json)
                                if (path === 'game.json' || path.endsWith('game.json') || path === 'player.json' || path.endsWith('player.json')) {
                                    item = {
                                        name: data.name || "Unknown Unlock",
                                        type: "unlock",
                                        rarity: "special", // Don't spawn randomly
                                        location: data.json,
                                        colour: "#fdcb6e", // Goldish
                                        size: 15,
                                        description: data.description,
                                        // Metadata for pickup logic
                                        instantTrigger: data.instantTrigger,
                                        unlockId: data.unlock,
                                        json: data.json,
                                        attr: data.attr,
                                        value: data.value,
                                        isUnlockWrapper: true, // Flag for renderer
                                        spawnable: data.spawnable
                                    };
                                } else {
                                    // Normal Item File
                                    // wrapper so it renders as an UNLOCK (Gold/Square) not the item itself
                                    item = {
                                        name: data.name || "Unlock Reward",
                                        type: "unlock", // FORCE TYPE TO UNLOCK
                                        rarity: "legendary",
                                        location: data.json, // The file it unlocks
                                        colour: "#fdcb6e", // Goldish
                                        size: 20,
                                        description: data.description,
                                        // Metadata
                                        instantTrigger: data.instantTrigger,
                                        unlockId: data.unlock,
                                        json: data.json,
                                        attr: data.attr,
                                        value: data.value,
                                        isUnlockWrapper: true, // Flag for renderer
                                        spawnable: data.spawnable
                                    };
                                }

                                if (item) {
                                    // Entities.js isUnlocked() + localStorage('game_unlocks') handles status.
                                    // Merge metadata if not present
                                    if (data.instantTrigger) item.instantTrigger = true;
                                    if (data.unlock) item.unlockId = data.unlock;
                                    if (data.attr) item.attr = data.attr;
                                    if (data.value) item.value = data.value;
                                    return item;
                                }
                            }
                            return null;
                        })
                        .catch(e => {
                            // console.warn("Failed to load unlock:", id); // Expected for non-item unlocks
                            return null;
                        })
                );
                const unlockedItems = await Promise.all(unlockPromises);
                const valid = unlockedItems.filter(i => i);
                log(`Loaded ${valid.length} spawnable unlocks.`);
                allItems = allItems.concat(valid);
            }
            window.allItemTemplates = allItems; // Expose for room drops

            // ENHANCE: Fetch color from target config
            await Promise.all(allItems.map(async (item) => {
                if (!item || !item.location) return;
                try {
                    const url = item.location.startsWith(JSON_PATHS.ROOT) ? item.location : `${JSON_PATHS.ROOT}${item.location}`;
                    const res = await fetch(`${url}`);
                    const config = await res.json();

                    // Check Top Level (Bombs/Modifiers) OR Bullet Level (Guns)
                    const color = config.colour || config.color ||
                        (config.Bullet && (config.Bullet.colour || config.Bullet.color));

                    if (color) {
                        item.colour = color;
                    }
                    if (config.rarity) {
                        item.rarity = config.rarity;
                    }
                } catch (e) {
                    // console.warn("Could not load config for color:", item.name);
                }
            }));
            if (!Globals.CACHE) Globals.CACHE = {};
            Globals.CACHE.itemTemplates = allItems;
        } else {
            // Use Cache
            allItems = Globals.CACHE.itemTemplates;
            log("Using Cached Items (Size:" + allItems.length + ")");
        }
        window.allItemTemplates = allItems;
        // NOW: Spawn based on granular DEBUG flags.
        const starters = allItems.filter(i => {
            if (!i) return false;

            // 1. Explicitly enabled by ALL flag
            if (DEBUG_FLAGS.SPAWN_ALL_ITEMS) return true;

            // 2. Category Checks
            const isGun = i.type === 'gun';
            const isBomb = i.type === 'bomb';
            const isMod = i.type === 'modifier';
            const loc = (i.location || "").toLowerCase();
            // Let's look for "inventory" in path.
            const isInventory = isMod && loc.includes('inventory');

            // Player Mods (Stats, Shields)
            const isPlayerMod = isMod && loc.includes('modifiers/player') && !isInventory;

            // Bullet Mods (Homing, FireRate, etc)
            const isBulletMod = isMod && loc.includes('modifiers/bullets');

            if (DEBUG_FLAGS.SPAWN_GUNS && isGun) return true;
            if (DEBUG_FLAGS.SPAWN_BOMBS && isBomb) return true;
            if (DEBUG_FLAGS.SPAWN_INVENTORY && isInventory) return true;
            if (DEBUG_FLAGS.SPAWN_MODS_PLAYER && isPlayerMod) return true;
            if (DEBUG_FLAGS.SPAWN_MODS_BULLET && isBulletMod) return true;

            return false;
        });
        log(`Found ${allItems.length} total items. Spawning ${starters.length} floor items.`);

        // Spawn them in a row
        // Spawn them in a grid within safe margins
        const marginX = Globals.canvas.width * 0.2;
        const marginY = Globals.canvas.height * 0.2;
        const safeW = Globals.canvas.width - (marginX * 2);
        const itemSpacing = 80;
        const cols = Math.floor(safeW / itemSpacing);

        starters.forEach((item, idx) => {
            const c = idx % cols;
            const r = Math.floor(idx / cols);

            Globals.groundItems.push({
                x: marginX + (c * itemSpacing) + (itemSpacing / 2),
                y: marginY + (r * itemSpacing) + (itemSpacing / 2),
                data: item,
                roomX: 0,
                roomY: 0,
                // Add physics properties immediately
                vx: 0, vy: 0,
                solid: true, moveable: true, friction: 0.9, size: 15,
                floatOffset: Math.random() * 100
            });
        });
        log(`Spawned ${starters.length} starter items.`);


        // Load all players
        Globals.availablePlayers = [];
        if (manData && manData.players) {
            const playerPromises = manData.players.map(p =>
                fetch(`/json/players/${p.file}`)
                    .then(res => res.json())
                    .then(data => ({ ...data, file: p.file })) // Keep file ref if needed
            );
            Globals.availablePlayers = await Promise.all(playerPromises);
        }

        // Default to first player
        if (Globals.availablePlayers.length > 0) {
            Globals.player = JSON.parse(JSON.stringify(Globals.availablePlayers[0]));
        } else {
            console.error("No players found!");
            Globals.player = { hp: 3, speed: 4, inventory: { keys: 0 } }; // Fallback
        }

        // Restore Stats if kept
        if (savedPlayerStats) {
            log("Restoring Full Player State");

            // Use Deep Merge to ensure version compatibility (New keys in defaults are kept)
            deepMerge(Globals.player, savedPlayerStats);

            if (savedPlayerStats.perfectStreak !== undefined) {
                Globals.perfectStreak = savedPlayerStats.perfectStreak;
            }
        }

        // Starting weapons for a fresh player: game.json (unlocks) wins over the player template
        const { gun: startGun, bomb: startBomb } = startingIds(Globals.player);
        // The ids are derived from Globals.gun / Globals.bomb from here on
        delete Globals.player.gunType;
        delete Globals.player.bombType;

        // --- Apply Permanent Upgrades ---
        if (!savedPlayerStats) {
            const bonusMaxHp = Save.float(KEYS.UPGRADE_PERMANENT_PREFIX + 'maxHp');
            if (bonusMaxHp > 0) {
                Globals.player.maxHp = (Globals.player.maxHp || 3) + bonusMaxHp;
                Globals.player.hp = Globals.player.maxHp;
                log("Applied permanent maxHp bonus:", bonusMaxHp);
            }

            const bonusKeys = Save.float(KEYS.UPGRADE_PERMANENT_PREFIX + 'keys');
            if (bonusKeys > 0) {
                if (!Globals.player.inventory) Globals.player.inventory = {};
                Globals.player.inventory.maxKeys = (Globals.player.inventory.maxKeys || 5) + bonusKeys;
                Globals.player.inventory.keys = (Globals.player.inventory.keys || 0) + bonusKeys;
                log("Applied permanent keys bonus:", bonusKeys);
            }

            const bonusSpeed = Save.float(KEYS.UPGRADE_PERMANENT_PREFIX + 'speed');
            if (bonusSpeed > 0) {
                Globals.player.speed += bonusSpeed;
                log("Applied permanent speed bonus:", bonusSpeed);
            }
        }

        // --- LOADOUT ---
        // Saved loadout wins (it carries modifiers). A level transition carries over exactly what you had;
        // otherwise a player with nothing saved gets the starting weapons.
        applyLoadout(await resolveLoadout({ startGun, startBomb, allowStartingItems: !savedPlayerStats }));
        saveLoadout();
        log("Loadout:", gunId(), bombId());

        // Check for SFX mute and ensure unlock status is respected
        const soundUnlocked = Globals.gameData.soundEffects || getUnlockedIds().includes('soundEffects');
        if (soundUnlocked) {
            Globals.gameData.soundEffects = true;
        } else {
            Globals.sfxMuted = true;
        }

        if (Globals.gameData.music || getUnlockedIds().includes('music')) {
            // Force enable if unlocked (override default config)
            Globals.gameData.music = true;
            // Respect previous state or load from storage
            if (Globals.musicMuted === undefined) {
                Globals.musicMuted = Save.str(KEYS.MUSIC_MUTED) === 'true';
            }
            // --- 1. INSTANT AUDIO SETUP ---
            // Ensure global audio is ready
            introMusic.loop = true;
            introMusic.volume = 0.4;
            Globals.introMusic = introMusic; // Expose for Entities

            // This attempts to play immediately.
            // If the browser blocks it, the 'keydown' listener below will catch it.
            if (!Globals.musicMuted) {
                introMusic.play().catch(() => {
                    log("Autoplay blocked: Waiting for first user interaction to start music.");
                });
            }

            // Fallback: Start music on the very first key press or click if autoplay failed
            // (a pad's or the touch controls' pretend key press doesn't count: the browser would block the music again)
            const startAudio = (e) => {
                if (e.type === 'keydown' && !e.isTrusted) return;
                if (introMusic.paused && !Globals.musicMuted) fadeIn(introMusic, 5000);
                if (Globals.audioCtx.state === 'suspended') Globals.audioCtx.resume();
                window.removeEventListener('keydown', startAudio);
                window.removeEventListener('mousedown', startAudio);
                window.removeEventListener('touchend', startAudio);
            };
            window.addEventListener('keydown', startAudio);
            window.addEventListener('mousedown', startAudio);
            window.addEventListener('touchend', startAudio);
        }

        // Init Menu UI
        if (!isRestart) updateWelcomeScreen();
        // Ammo is set up in startGame() once the loadout is known



        // 4. Load Room Templates (Dynamic from Level Data)
        Globals.roomTemplates = {};
        const roomProtos = [];

        // Helper to load a room file
        const loadRoomFile = (path, type) => {
            if (!path || path.trim() === "") return Promise.resolve();
            // Handle relative paths from JSON (e.g. "rooms/start.json")
            // Ensure we don't double stack "json/" if valid path provided
            const url = path.startsWith('http') || path.startsWith('/') || path.startsWith('json/') ? path : `json/${path}`;
            return fetch(url)
                .then(res => {
                    if (!res.ok) throw new Error("404");
                    return res.json();
                })
                .then(data => {

                    // ID Generation: Handle "room.json" collision
                    const parts = path.split('/');
                    let id = parts[parts.length - 1].replace('.json', '');
                    if (id === 'room' && parts.length > 1) {
                        id = parts[parts.length - 2]; // Use folder name (e.g. "boss4", "start")
                    }

                    data.templateId = id;
                    data._file = url; // where it came from, for the debug "Edit this room" button
                    // Tag it
                    if (type) data._type = type;

                    // Store
                    // SAFETY CHECK: Don't overwrite a 'start' room with a 'normal' one (Race condition fix)
                    if (Globals.roomTemplates[id] && Globals.roomTemplates[id]._type === 'start' && type !== 'start') {
                        // We already have a definitive Start Room for this ID. Don't downgrade it.
                        // However, we might want to store it by path still?
                        Globals.roomTemplates[path] = data; // Store path variant anyway
                        log(`Skipping override of Start Room ${id} with normal variant.`);
                        return;
                    }

                    Globals.roomTemplates[id] = data;
                    // Also store by full path just in case
                    Globals.roomTemplates[path] = data;
                    log(`Loaded Room: ${id} (${type || 'normal'})`);
                })
                .catch(err => console.error(`Failed to load room: ${path}`, err));
        };

        // A. Standard Rooms
        let available = Globals.gameData.availablerooms || [];
        available = available.filter(p => p && p.trim() !== "");
        // If empty, fallback to manifest?
        // ONE CHECK: Only fallback if we DON'T have a startRoom/bossRoom config
        // meaning we are truly in a "default game" state, not a specific level file state.
        //is this required?
        if (available.length === 0 && !Globals.gameData.startRoom && !Globals.gameData.bossRoom) {
            // FALLBACK: Load from old manifest
            try {
                const m = await fetch(JSON_PATHS.MANIFESTS.ROOMS).then(res => res.json());
                if (m.rooms) {
                    m.rooms.forEach(r => roomProtos.push(loadRoomFile(`rooms/${r}/room.json`, 'normal')));
                    // Also try to load start/boss legacy
                    roomProtos.push(loadRoomFile(JSON_PATHS.DEFAULTS.START_ROOM, 'start'));
                    roomProtos.push(loadRoomFile(JSON_PATHS.DEFAULTS.BOSS_ROOM, 'boss'));
                }
            } catch (e) { console.warn("No legacy manifest found"); }
        } else {
            available.forEach(path => roomProtos.push(loadRoomFile(path, 'normal')));
        }

        // C. Explicit Start Room
        if (Globals.gameData.startRoom) {
            roomProtos.push(loadRoomFile(Globals.gameData.startRoom, 'start'));
        }

        // D. Secret Rooms (FIX: Needed to be explicitly loaded)
        if (Globals.gameData.secretrooms) {
            Globals.gameData.secretrooms.forEach(path => {
                roomProtos.push(loadRoomFile(path, 'secret'));
            });
        }
        // NEW: Load Special Secret Rooms (Trophy, Home, Matrix)
        if (Globals.gameData.trophyRoom && Globals.gameData.trophyRoom.active) {
            roomProtos.push(loadRoomFile(Globals.gameData.trophyRoom.room, 'secret'));
        }
        if (Globals.gameData.homeRoom && Globals.gameData.homeRoom.active) {
            roomProtos.push(loadRoomFile(Globals.gameData.homeRoom.room, 'secret'));
        }
        if (Globals.gameData.matrixRoom && Globals.gameData.matrixRoom.active) {
            roomProtos.push(loadRoomFile(Globals.gameData.matrixRoom.room, 'secret'));
        }

        // B. Boss Rooms
        let bosses = Globals.gameData.bossrooms || [];
        // Support singular 'bossRoom' fallback
        if (Globals.gameData.bossRoom && Globals.gameData.bossRoom.trim() !== "") {
            bosses.push(Globals.gameData.bossRoom);
        }
        bosses = bosses.filter(p => p && p.trim() !== "");
        bosses.forEach(path => roomProtos.push(loadRoomFile(path, 'boss')));
        // Optional side rooms: item, challenge and sacrifice (Level.js places them)
        [['itemRoom', 'item'], ['challengeRoom', 'challenge'], ['sacrificeRoom', 'sacrifice']].forEach(([key, type]) => {
            const cfg = Globals.gameData[key];
            if (cfg && cfg.active) roomProtos.push(loadRoomFile(cfg.room || `json/rooms/special/${type}/room.json`, type));
        });
        // C. Shop Room
        if (Globals.gameData.shop && Globals.gameData.shop.active && Globals.gameData.shop.room) {
            roomProtos.push(loadRoomFile(Globals.gameData.shop.room, 'shop'));
        }

        // Puzzle rooms (Level.js swaps a few ordinary rooms for them; Puzzles.js runs them)
        (Globals.gameData.puzzleRooms?.rooms || []).forEach(path => roomProtos.push(loadRoomFile(path, 'puzzle')));

        // Mini boss room
        if (Globals.gameData.miniBoss?.room) roomProtos.push(loadRoomFile(Globals.gameData.miniBoss.room, 'miniboss'));

        // D. Upgrade Room
        if (Globals.isUpgradeUnlocked && Globals.gameData.upgradeRoom && typeof Globals.gameData.upgradeRoom === 'object' && Globals.gameData.upgradeRoom.room) {

            roomProtos.push(loadRoomFile(Globals.gameData.upgradeRoom.room, 'upgrade'));
        }

        // WAIT FOR ALL TEMPLATES TO LOAD BEFORE GENERATING LEVEL
        log("WAITING FOR ROOM PROTOS:", roomProtos.length);
        await Promise.all(roomProtos);
        log("ROOM TEMPLATES LOADED:", Object.keys(Globals.roomTemplates));

        Globals.areAssetsLoaded = true; // Flag for startGame

        // 4. Pre-load ALL enemy templates
        Globals.enemyTemplates = {};
        const enemyManifest = await fetch('json/enemies/manifest.json').then(res => res.json()).catch(() => ({ enemies: [] }));
        const ePromises = enemyManifest.enemies.map(id =>
            fetch(`json/enemies/${id}.json`)
                .then(res => res.json())
                .then(data => {
                    // Use the last part of the path as the key (e.g. "special/firstboss" -> "firstboss")
                    const key = id.split('/').pop();
                    Globals.enemyTemplates[key] = data;
                })
        );
        await Promise.all(ePromises);

        // 5. Generate Level
        const urlParams = new URLSearchParams(window.location.search);
        const isDebugRoom = DEBUG_FLAGS.TEST_ROOM || urlParams.get('debugRoom') === 'true';
        DEBUG_FLAGS.TEST_ROOM = isDebugRoom;

        if (DEBUG_FLAGS.START_BOSS) {
            Globals.bossCoord = "0,0";
            Globals.goldenPath = ["0,0"];
            Globals.bossIntroEndTime = Date.now() + 2000;
            Globals.levelMap["0,0"] = { roomData: JSON.parse(JSON.stringify(Globals.roomTemplates["boss"])), cleared: false };
        }
        else if (isDebugRoom) {
            // --- EDITOR TEST ROOM BYPASS ---
            try {
                const debugJson = Save.str(KEYS.DEBUG_ROOM);
                if (debugJson) {
                    const debugData = JSON.parse(debugJson);

                    Globals.bossCoord = "0,0";
                    Globals.goldenPath = ["0,0"];
                    Globals.levelMap["0,0"] = { roomData: debugData, cleared: false }; // Directly inject into map

                    // Force Skip Welcome
                    Globals.gameData.showWelcome = false;
                } else {
                    console.error("No debugRoomData found in localStorage");
                    generateLevel(Globals.gameData.NoRooms !== undefined ? Globals.gameData.NoRooms : 11);
                }
            } catch (e) {
                console.error("Failed to load test room", e);
                generateLevel(Globals.gameData.NoRooms !== undefined ? Globals.gameData.NoRooms : 11);
            }
        }
        else if (nextLevel && (Globals.gameData.tiles || Globals.gameData.enemies)) {
            log("Single Room Mode Detected via nextLevel");
            Globals.bossCoord = "0,0";
            Globals.goldenPath = ["0,0"];
            // Use gData as the room source since nextLevel was merged into it
            Globals.levelMap["0,0"] = { roomData: JSON.parse(JSON.stringify(Globals.gameData)), cleared: false };
        }
        else {
            generateLevel(Globals.gameData.NoRooms !== undefined ? Globals.gameData.NoRooms : 11);
        }

        const startEntry = Globals.levelMap["0,0"];
        Globals.roomData = startEntry.roomData;
        //only show intro if it is first time in the room
        if (!Globals.visitedRooms["0,0"]) {
            Globals.roomIntroEndTime = Globals.roomData.showIntro ? (Date.now() + 2000) : 0;
        }
        Globals.visitedRooms["0,0"] = startEntry;

        // If we loaded a specific room/level (via nextLevel or debug), we need to ensure enemies are spawned
        // generateLevel usually handles this for procedural levels, but here we might be bypassing it.
        // We need to re-trigger spawnEnemies for the current room if it wasn't done.
        // CHECK: generateLevel populates the map. If we injected "0,0" manually (debug), we need to spawn.
        if (nextLevel || isDebugRoom || DEBUG_FLAGS.START_BOSS) {
            log("Debug/Direct Load: Spawning Enemies for 0,0");
            spawnEnemies(Globals.roomData);
            spawnChests(Globals.roomData);
            spawnSwitches(Globals.roomData);
        }

        Globals.canvas.width = Globals.roomData.width || 800;
        Globals.canvas.height = Globals.roomData.height || 600;

        // if (gameState === STATES.PLAY) { spawnEnemies(); ... } 
        // Logic removed: startGame() handles spawning now.
        Globals.isGameStarting = false;

        if (!Globals.gameLoopStarted) {
            Globals.gameLoopStarted = true;
            draw();
        }

        // Start Run Timer
        // on restart if its a new game (NOT level transition)
        if (isRestart && !nextLevel) {
            Globals.runStartTime = Date.now();
            Globals.runElapsedTime = 0;
        }

        // Level Split Tracking
        Globals.levelStartTime = Date.now();

        // AUTO START IF CONFIGURED (After everything is ready)
    } finally {
        Globals.isInitializing = false;
        const loadingEl = document.getElementById('loading');
        if (loadingEl) loadingEl.style.display = 'none';
        // Moved here to ensure isInitializing is false before starting
        const params = new URLSearchParams(window.location.search);
        const shouldAutoStart = Globals.gameData.showWelcome === false || isRestart || params.get('autostart') === 'true';

        log("TRACER: initGame End. shouldAutoStart=", shouldAutoStart);

        if (shouldAutoStart) {
            // Pass savedPlayerStats existence as keepState flag
            startGame((savedPlayerStats && Object.keys(savedPlayerStats).length > 0) ? true : false);
        } else {
            // Manual Start (Show Welcome)
            log("Waiting for user input (Welcome Screen)...");
            Globals.gameState = STATES.START;
            Globals.elements.welcome.style.display = 'flex';
            Curtain.open();
            //document.getElementById('welcome').style.display = 'flex';
            updateWelcomeScreen();
        }
        window.startGame = startGame;
    }
}

export async function startGame(keepState = false) {
    // Force Audio Resume on User Interaction
    if (Globals.audioCtx.state === 'suspended') Globals.audioCtx.resume();

    // Guard against starting while Initializing or Unlocking or already starting
    log("TRACER: startGame Called");

    // NEW: Wait for loading if initGame is still running
    if (Globals.isInitializing) {
        log("TRACER: Waiting for initialization...");
        while (Globals.isInitializing) {
            await new Promise(r => setTimeout(r, 100));
        }
    }
    // Also ensure templates are actually loaded (if startGame called directly)
    if (!Globals.areAssetsLoaded && !keepState) {
        console.warn("TRACER: Assets not loaded yet? Waiting...");
        // Ideally should call initGame() if not running, but assume initGame runs on load.
        // Just wait loop in case it's mid-load but isInitializing flag logic is weird.
    }

    if (Globals.gameState === STATES.PLAY || Globals.isGameStarting || Globals.isUnlocking) return;
    Globals.isGameStarting = true;

    // MUSIC TRANSITION (Welcome -> Gameplay)
    const unlockedIds = getUnlockedIds();
    const isMusicUnlocked = unlockedIds.includes('music');
    // Force update Globals music state
    Globals.gameData.music = isMusicUnlocked;

    if (isMusicUnlocked) {
        // If we have a specific level track pending
        if (Globals.levelMusic) {
            // Switch track
            // Check current src to avoid reload if same (ignoring query parameters)
            const targetFileName = Globals.levelMusic.split('/').pop().split('?')[0];
            const currentFileName = introMusic.src ? introMusic.src.split('/').pop().split('?')[0] : "";

            if (currentFileName !== targetFileName) {
                introMusic.src = Globals.levelMusic;
                introMusic.load();
                if (!Globals.musicMuted) {
                    introMusic.play().catch(e => console.warn("Switched Level Music Play Blocked", e));
                }
                log("Switched to Level Music:", Globals.levelMusic);
            } else if (introMusic.paused && !Globals.musicMuted) {
                // If it's the same track but was paused, resume it, ONLY if not muted
                introMusic.play().catch(e => console.warn("Resume Level Music Play Blocked", e));
            }
        }
        // If no level override, keep playing whatever is playing (Intro)
    } else {
        // Locked -> Stop any music from Welcome screen
        fadeOut(introMusic, 500);
        log("Music Locked - Stopping Playback");
    }

    // Check Lock
    const p = Globals.availablePlayers[Globals.selectedPlayerIndex];

    if (!keepState && p && p.locked) {
        log("Player Locked - Cannot Start");
        Globals.isGameStarting = false;
        return;
    }

    // SEED OVERRIDE FROM UI
    const seedInput = document.getElementById('seedInput');
    if (seedInput && seedInput.value && seedInput.value.trim() !== "") {
        const val = seedInput.value.trim();
        // FORCE Reset RNG State even if value is same (fixes restart bug)
        Globals.setSeed(val);
    }
    // So if val was different, we MUST regenerate.

    if (!keepState && seedInput && seedInput.value && seedInput.value.trim() !== "") {
        const val = seedInput.value.trim();
        log("Regenerating level with selected seed:", Globals.seed);
        generateLevel(Globals.gameData.NoRooms !== undefined ? Globals.gameData.NoRooms : 11);

        // Also must respawn enemies for the start room (0,0) as generateLevel resets map
        if (Globals.levelMap["0,0"]) {
            Globals.roomData = Globals.levelMap["0,0"].roomData;
            if (!Globals.visitedRooms["0,0"]) {
                Globals.roomIntroEndTime = Globals.roomData.showIntro ? (Date.now() + 2000) : 0;

            }
        }
    }

    // Increment Run Count (Persisted)
    if (!keepState && !Globals.isRestart) {
        // Simpler: Just check if we are resetting logic.
        // If keepState is FALSE, it's a fresh run (or restart).
        Globals.NumberOfRuns++;
        Save.set(KEYS.NUMBER_OF_RUNS, Globals.NumberOfRuns);

        // RESET TIMER
        Globals.runStartTime = Date.now();
        Globals.runElapsedTime = 0;
        Globals.SessionRunTime = 0; // Fix persisted welcome screen timer

        resetSessionStats();
    }

    // Show Loading Screen immediately to block input/visuals
    // BUT skip if restarting (same level) to show teleport effect.
    // Show if transitioning levels (clean slate).
    const loadingEl = document.getElementById('loading');
    if (loadingEl && (!Globals.isRestart || Globals.isLevelTransition)) loadingEl.style.display = 'flex';
    Globals.elements.welcome.style.display = 'none';

    // Apply Selected Player Stats
    // IF keepState is true, we assume player object is already correctly set (loaded or preserved)
    if (!keepState && p) {
        // Apply stats but keep runtime properties like x/y if needed (though start resets them)
        // Actually initGame reset player.x/y already.
        const defaults = { x: 300, y: 200, roomX: 0, roomY: 0 };
        Globals.player = { ...defaults, ...JSON.parse(JSON.stringify(p)) };
        if (!Globals.player.maxHp) Globals.player.maxHp = Globals.player.hp || 3;
        if (!Globals.player.inventory) Globals.player.inventory = { keys: 0, bombs: 0 };

        // RE-APPLY GameOverrides (Fixed: startGame was wiping initGame overrides)
        // Starting weapons (only used if nothing is saved): game.json (unlocks) wins over the template
        Globals.startWeapons = startingIds(Globals.player);
        delete Globals.player.gunType;
        delete Globals.player.bombType;

        // RESTORE RED SHARDS (Fix: startGame wiped initGame sync)
        const storedRed = Save.str(KEYS.CURRENCY_RED);
        if (storedRed && Globals.player.inventory) {
            Globals.player.inventory.redShards = parseInt(storedRed);
            Globals.player.redShards = parseInt(storedRed); // Sync legacy too
        }

        // --- Apply Permanent Upgrades ---
        claimUpgrades(); // (any bought but left on the upgrade room floor are yours)
        let upgrades = [];
        try {
            upgrades = getUpgrades();
        } catch (e) {
            console.error("Failed to parse game_upgrades", e);
        }

        upgrades.forEach(u => {
            if (u.type === 'player' && u.attr) {
                const parts = u.attr.split('.');
                let current = Globals.player;
                for (let i = 0; i < parts.length - 1; i++) {
                    if (current[parts[i]] === undefined) current[parts[i]] = {};
                    current = current[parts[i]];
                }
                const last = parts[parts.length - 1];

                // If it's explicitly a boolean (or string boolean), just set it.
                if (typeof u.value === 'boolean') {
                    current[last] = u.value;
                } else if (typeof u.value === 'string' && (u.value.toLowerCase() === 'true' || u.value.toLowerCase() === 'false')) {
                    current[last] = u.value.toLowerCase() === 'true';
                } else {
                    const base = current[last] ?? (parts[0] === 'inventory' ? INVENTORY_DEFAULTS[last] : undefined);
                    current[last] = (parseFloat(base) || 0) + (parseFloat(u.value) || 1);
                }

                // Special linking syncs
                if (u.attr === 'maxHp') {
                    Globals.player.hp = Globals.player.maxHp;
                }
                // Sync actual keys to maxKeys if maxKeys is upgraded
                if (u.attr === 'inventory.maxKeys') {
                    Globals.player.inventory.keys = (Globals.player.inventory.keys || 0) + (parseFloat(u.value) || 1);
                }

                log(`Applied permanent upgrade JSON: ${u.attr} +${u.value || 1}`);
            }
        });
    }

    // Async Load Assets then Start
    // Async Load Assets then Start
    (async () => {
        try {
            // FIXED: Fetch weapons if NOT preserving state OR if Globals.gun was lost from RAM
            // If keepState is true, 'gun' and 'bomb' globals retain their runtime modifications (upgrades).
            if (!keepState || !Globals.gun || Object.keys(Globals.gun).length === 0) {
                const start = Globals.startWeapons || {};
                // Walking in from the last level carries over exactly what you had: empty hands stay empty
                // (you left Pip's gun and bomb on the floor). Only a run that starts here is handed the pair.
                applyLoadout(await resolveLoadout({ startGun: start.gun, startBomb: start.bomb, allowStartingItems: !keepState }));
                saveLoadout();
            } else {
                log("Keeping existing Weapon State (Gun/Bomb globals preserved in RAM)");
            }

            if (loadingEl) loadingEl.style.display = 'none'; // Hide loading when done


            // Initialize Ammo for new gun (Only if NOT keeping state or if we swapped guns?)
            // If keeping state, ammo should be preserved.
            if (!keepState && Globals.gun.Bullet?.ammo?.active) {
                Globals.player.ammoMode = Globals.gun.Bullet?.ammo?.type || 'finite';
                Globals.player.maxMag = Globals.gun.Bullet?.ammo?.amount || 100;
                Globals.player.reloadTime = Globals.gun.Bullet?.ammo?.resetTimer !== undefined ? Globals.gun.Bullet?.ammo?.resetTimer : (Globals.gun.Bullet?.ammo?.reload || 1000);
                Globals.player.ammo = Globals.player.maxMag;
                Globals.player.reloading = false;
                Globals.player.reserveAmmo = (Globals.player.ammoMode === 'reload') ? ((Globals.gun.Bullet?.ammo?.maxAmount || 0) - Globals.player.maxMag) : (Globals.gun.Bullet?.ammo?.recharge ? Infinity : 0);
                if (Globals.player.reserveAmmo < 0) Globals.player.reserveAmmo = 0;
            }

            // Start Game
            log("TRACER: startGame Async End -> PLAY");
            Globals.gameState = STATES.PLAY;
            // Never leave the game over / pause overlay up once play starts
            if (Globals.elements.overlay) Globals.elements.overlay.style.display = 'none';
            emit(EVENTS.RUN_STARTED, { level: Globals.gameData.name || null });
            Globals.elements.welcome.style.display = 'none';
            /*
            replaced by upadate UI
            if (Globals.elements.ui) {
                // Manage UI Components Independently
                Globals.elements.overlay.style.display = 'none'; // Ensure Game Over screen is hidden
                // Show Parent UI Container
                Globals.elements.ui.style.display = 'flex';
                const statsPanel = document.getElementById('stats-panel');
                if (statsPanel) statsPanel.style.display = (Globals.gameData.showStatsPanel !== false) ? 'block' : 'none';
                // FORCE UI UPDATE for Room Namem why? NOTE: not sure this is required
                //document.getElementById("roomName").innerText = Globals.roomData.name || "Unknown Room";
            }
            */
            // Show Level Title
            if (Globals.gameData.description || Globals.gameData.name) {
                showLevelTitle(Globals.gameData.description || Globals.gameData.name);
            }

            // Minimap Visibility
            if (Globals.mapCanvas) Globals.mapCanvas.style.display = (Globals.gameData.showMinimap !== false) ? 'block' : 'none';

            // If starting primarily in Boss Room (Debug Mode), reset intro timer
            if (Globals.roomData.isBoss) {
                Globals.bossIntroEndTime = Date.now() + 2000;
            }

            spawnEnemies();
            spawnChests(Globals.roomData);

            // Check for Start Room Bonus (First Start)
            if (Globals.gameData.rewards && Globals.gameData.rewards.startroom) {
                const dropped = spawnRoomRewards(Globals.gameData.rewards.startroom);
                if (dropped) {
                    spawnFloatingText(Globals.player.x, Globals.player.y, "START BONUS!", "#3498db");
                }
            }

            // "Starting Gun" / "Starting Bomb" upgrades: free ones wait in the first room of the run
            spawnStartItems().forEach(it => spawnFloatingText(it.x, it.y - 30, it.startItem === 'gun' ? "STARTING GUN!" : "STARTING BOMB!", "#f1c40f"));
            offerTools(); // a new run at level 4 with empty hands: the Keeper puts a gun and a bomb down

            renderDebugForm();
            updateUI();
        } catch (err) {
            console.error("Error starting game assets:", err);
            // Re-show welcome if failed so user can try again
            Globals.elements.welcome.style.display = 'flex';
            Globals.isGameStarting = false;
        } finally {
            Globals.isGameStarting = false;
        }
    })();
}

// update loop
export function update() {
    // 0. STOP updates if loading/initializing OR unlocking to prevent movement during transition
    if (Globals.isInitializing || Globals.isUnlocking) return;

    // 0. Global Inputs (Restart/Menu from non-play states)
    if (handleGlobalInputs({ restartGame, goToWelcome, newRun })) return;

    // Music and SFX toggles (Global) - Allow toggling in Start, Play, etc.
    updateMusicToggle();
    updateSFXToggle();

    // 1. If already dead or in credits, stop all logic
    if (Globals.gameState === STATES.GAMEOVER || Globals.gameState === STATES.WIN || Globals.gameState === STATES.CREDITS) return;

    // 2. TRIGGER GAME OVER
    // "Second Chance" upgrade: come back instead of dying
    if (Globals.player.hp <= 0 && trySecondChance()) {
        spawnFloatingText(Globals.player.x, Globals.player.y - 40, "SECOND CHANCE!", "#f1c40f", 2);
        if (SFX.restart) SFX.restart();
        updateUI();
    }
    if (Globals.player.hp <= 0) {
        updateGameStats('death');
        Globals.player.hp = 0; // Prevent negative health
        updateUI();    // Final UI refresh
        gameOver();    // Trigger your overlay function
        return;        // Exit loop
    }
    if (Globals.gameState !== STATES.PLAY) return;
    if (Globals.audioCtx.state === 'suspended') Globals.audioCtx.resume();

    updateItems(); // Check for item pickups
    updateFloatingTexts(); // Animate floating texts
    // Removed updateChests from here to fix collision order

    //const now = Date.now(); // Check for item pickups

    // const roomLocked = aliveEnemies.length > 0;
    const roomLocked = isRoomLocked();

    // DETAIL: Trigger Ghost Speech on Door Close (Transition Unlocked -> Locked)
    if (roomLocked && !Globals.wasRoomLocked) {
        // Find active Ghost
        const ghost = Globals.enemies.find(en => en.type === 'ghost' && !en.isDead);
        if (ghost) {
            triggerSpeech(ghost, 'ghost_doors_close', null, true);
        }
    }
    // DETAIL: Green Shards on Room Clear (Locked -> Unlocked)
    else if (!roomLocked && Globals.wasRoomLocked) {
        // Award Green Shards
        // Amount = Hardness + Random(0-Hardness)
        const base = Globals.gameData.hardness || 1;
        const reward = Math.ceil(base + Math.random() * base);
        // addGreenShards(reward); // OLD INTANT ADD
        // spawnShard(Globals.player.x, Globals.player.y, 'green', reward); // DISABLED: Now handled by Enemy Drops (rewards.shards.green)
    }
    Globals.wasRoomLocked = roomLocked;

    const aliveEnemies = Globals.enemies.filter(en => !en.isDead); // Keep for homing logic
    const doors = Globals.roomData.doors || {};

    // 1. Inputs & Music
    // updateRestart(); // HANDLED BY INPUT.JS & GHOST TRAP BELOW
    updateRemoteDetonation(); // Remote Bombs - Check BEFORE Use consumes space
    updateBombInteraction(); // Kick/Interact with Bombs
    if (Globals.keys["Space"] && !onUpgradeSwitch() && !puzzleWantsSpace()) updateUse(); // on an upgrade switch, Space buys instead (and at the claw machine it drops the claw)
    // Trapped by the ghost: no pause, restart or new run, she just laughs at you
    // (not in a chase, where she is there the whole level)
    if (Globals.ghostSpawned && !isChase()) {
        ghostTaunt();
    } else if (Globals.gameData.pause !== false) {
        if (Globals.keys["KeyP"]) {
            Globals.keys["KeyP"] = false; // Prevent repeated triggers
            gameMenu();
            return;
        }
        // If 9/0 reached here (unlikely, as Input.js handles them), consume
        if (Globals.keys["Digit9"]) Globals.keys["Digit9"] = false;
        if (Globals.keys["Digit0"]) Globals.keys["Digit0"] = false;
    }

    // 2. World Logic
    // FORCE ROOM FREEZE IMMUNITY
    // Ensure player immunity matches room freeze (prevents resets)
    if (Date.now() < Globals.roomFreezeUntil) {
        Globals.player.invulnUntil = Math.max(Globals.player.invulnUntil || 0, Globals.roomFreezeUntil);
    }

    updateBoxedIn(); // shut in by crates with no bomb: the lock switch comes to you (Escape.js)
    updatePuzzles(); // A puzzle room's pads, switches, blocks and the rest (before the doors are checked)
    updateRoomLock();
    updateBombDropping();
    checkRemoteExplosions(); // Check for off-screen booms
    updateBombsPhysics(); // Bomb Physics (Push/Slide)
    updateMovementAndDoors(doors, roomLocked);

    updateChests(); // Resolve new position collision
    updateSwitches();

    // 3. Combat Logic
    updateShooting();
    // updateRemoteDetonation(); // moved up
    updateReload(); // Add reload state check
    updateBulletsAndShards(aliveEnemies); // Pass enemies for homing check
    updateEnemies(); // Enemy movement + player collision handled inside
    updateObstacles(); // Pits, and push anything stuck in a wall back out
    updateRoomFeatures(); // Item stands, the sacrifice altar
    updateFinale(); // The end of the boss rush: the ghost, the switch, the portal
    updateModifier(); // The room's twist, if it has one

    // Update Run Timer
    if (Globals.runStartTime > 0) {
        Globals.runElapsedTime = Date.now() - Globals.runStartTime;
    }

    // Update Ghost Time (Delta Time Calculation)
    const now = Date.now();
    const dt = now - (Globals.lastUpdate || now);
    Globals.lastUpdate = now;

    Globals.ghostTimerActive = Globals.enemies.some(e => e.type === 'ghost' && !e.isDead);
    if (Globals.ghostTimerActive) {
        Globals.ghostTime += dt;
        Globals.ghostTimeSurvived += dt;
        Globals.ghostTimeSessionSurvived += dt;
    }

    // 4. Transitions
    updateRoomTransitions(doors, roomLocked);

    // Shield Regen
    updateShield();

    updatePortal();
    updateGhost(); // Check for ghost spawn
}

// What the ghost says to each key. R and N were restart and new run before they moved to 0 and 9.
const GHOST_TAUNTS = {
    KeyP: 'ghost_pause',
    KeyR: 'ghost_restart', Digit0: 'ghost_restart',
    KeyN: 'ghost_newgame', Digit9: 'ghost_newgame',
};

export function ghostTaunt() {
    const pressed = Object.keys(GHOST_TAUNTS).filter(k => Globals.keys[k]);
    if (!pressed.length) return;
    pressed.forEach(k => { Globals.keys[k] = false; }); // consume

    const ghost = Globals.enemies.find(e => e.type === 'ghost' && !e.isDead);
    const now = Date.now();
    if (!ghost || now - (ghost.lastTaunt || 0) < 1000) return; // a held key doesn't make her stutter
    ghost.lastTaunt = now;

    const key = GHOST_TAUNTS[pressed[0]];
    const lines = Globals.speechData?.types?.[key] || ["You cannot escape me!!"];
    Globals.floatingTexts = []; // she talks over everything
    triggerSpeech(ghost, key, lines[Math.floor(Math.random() * lines.length)], true);
}

export function updateReload() {
    if (Globals.player.reloading) {
        const now = Date.now();
        if (now - Globals.player.reloadStart >= Globals.player.reloadDuration) {
            // Reload Complete
            if (Globals.player.ammoMode === 'recharge') {
                Globals.player.ammo = Globals.player.maxMag;
            } else {
                const needed = Globals.player.maxMag - Globals.player.ammo;
                const take = Math.min(needed, Globals.player.reserveAmmo);
                Globals.player.ammo += take;
                if (Globals.player.ammoMode === 'reload') Globals.player.reserveAmmo -= take;
            }

            Globals.player.reloading = false;
            log("Reloaded!");
        }
    }
}

export function updateMusicToggle() {
    // If music is NOT enabled (either via config or unlock), do not allow toggling
    // Check both GameData (instant ref) and Storage (persistence ref)
    const unlockedIds = getUnlockedIds();
    const isUnlocked = Globals.gameData.music || unlockedIds.includes('music');
    if (!isUnlocked) {
        // Ensure it stays muted if locked
        if (!Globals.musicMuted) Globals.musicMuted = true;
        return;
    }

    if (Globals.keys['Digit7']) {
        Globals.keys['Digit7'] = false; // consume key
        Globals.musicMuted = !Globals.musicMuted;
        if (Globals.musicMuted) {
            log("Music Muted");
            fadeOut(introMusic, 2000); // Smooth fade out
            if (window.cracktroAudio) fadeOut(window.cracktroAudio, 2000);
        } else {
            log("Music Unmuted");
            // Only play if we are in state where music should play
            // Allow START(0), PLAY(1), GAMEOVER(2), GAMEMENU(3), WIN(4)
            if ([0, 1, 2, 3, 4].includes(Globals.gameState)) {
                fadeIn(introMusic, 5000); // Smooth fade in
            }
        }
        Save.set(KEYS.MUSIC_MUTED, Globals.musicMuted);
    }

}

export function gameOver() {
    Globals.gameOver = gameOver; // Re-assign if needed, or ensure it's set

    // Determine state if not already set (default to GAMEOVER if just called independently)
    if (Globals.gameState !== STATES.WIN) {
        if (Globals.gameState !== STATES.GAMEOVER) emit(EVENTS.GAME_OVER);
        Globals.gameState = STATES.GAMEOVER;
    }

    // Save Persistent Stats (Lifetime)
    // Note: session stats are reset on next run, so current values are added to lifetime logic in saveGameStats.
    saveGameStats();

    Globals.elements.overlay.style.display = 'flex';
    // Fix: Count unique visited rooms instead of displacement
    //Globals.elements.stats.innerText = getGameStats(0);
    document.getElementById('stats').innerText = getGameStats(0);
    const h1 = document.querySelector('#overlay h1');
    if (Globals.gameState === STATES.WIN) {
        h1.innerText = "VICTORY!";
    } else {
        h1.innerText = "Game Over";
        h1.style.color = "red";
    }

    // Show/Hide Layout based on Win/Loss
    const continueBtn = Globals.elements.overlay.querySelector('#continueBtn');
    const menuBtn = Globals.elements.overlay.querySelector('#menuBtn');
    const restartBtn = Globals.elements.overlay.querySelector('#restartBtn');
    const newRunBtn = Globals.elements.overlay.querySelector('#newRunBtn');

    //check if there is a seed to show
    if (Globals.gameData.showSeed == true) document.getElementById('modalSeed').innerText = `Seed: ${Globals.seed || ''}`;


    if (Globals.gameState === STATES.WIN) {
        // Victory: Show Continue (Enter)
        continueBtn.style.display = 'block';
        continueBtn.innerText = "Continue (Enter) ";
        menuBtn.style.display = 'none'; // Hide Menu button on Victory? Or Keep it mapped to M?
        // Let's keep Menu visible but maybe mapped to M?
        // User asked for "Main Menu (Enter)" for DEATH popup. 
        // For Victory, they asked for "Enter to Continue".

        restartBtn.style.display = 'none';
        if (newRunBtn) newRunBtn.style.display = 'none';
    } else {
        // Death (Game Over)
        // Request: "Main Menu (Enter)"
        continueBtn.style.display = 'none'; // Hide continue on death (unless we want the revive hack visible)
        // If I hide continue, M/C keys still work.

        menuBtn.style.display = 'block';
        menuBtn.innerText = "Main Menu (Enter)";

        restartBtn.style.display = 'block';
        if (newRunBtn) newRunBtn.style.display = 'block';
    }
}

export function gameWon() {
    Globals.gameState = STATES.WIN;
    emit(EVENTS.GAME_WON);

    // Play End Game Music if configured and allowed
    // Play End Game Music if configured and allowed
    if (Globals.gameData.music) {
        const endMusic = Globals.gameData.endGameMusic || 'assets/music/endgame.mp3';
        if (!introMusic.src || !introMusic.src.includes(endMusic.split('/').pop())) {
            introMusic.src = endMusic;
            introMusic.play().catch(e => console.warn("Failed to play end music", e));
            log("Playing End Game Music:", endMusic);
        }
    }

    // Stats Update
    Globals.gameBeatCount++;
    Globals.gameBeatSessionCount++;
    if (Globals.BestRunTime === 0 || Globals.SessionRunTime < Globals.BestRunTime) {
        Globals.BestRunTime = Globals.SessionRunTime;
        Save.set(KEYS.BEST_RUN_TIME, Globals.BestRunTime);
    }

    // Persist all stats
    saveGameStats();

    Globals.elements.overlay.style.display = 'flex';
    document.getElementById('stats').innerText = getGameStats(1);

    // Explicitly call gameOver logic to update UI text/buttons sharing logic
    gameOver();
}

// (Input.js pauses the game when the window loses focus)
Globals.gameMenu = () => gameMenu();

export function gameMenu() {
    if (Globals.gameState === STATES.GAMEMENU) return; // already paused
    Globals.gameState = STATES.GAMEMENU;
    Globals.pauseStartTime = Date.now(); // Record Pause Start
    // Pause stops the music; Continue picks it up where it left off
    Globals.musicPausedByMenu = !introMusic.paused;
    if (Globals.musicPausedByMenu) introMusic.pause();
    Globals.elements.overlay.style.display = 'flex';
    const title = document.getElementById('overlayTitle');
    if (title) title.innerText = "Paused";
    // The run so far, and the seed (only game over filled these in, so pause showed the page's placeholder)
    document.getElementById('stats').innerText = getGameStats(0);
    const seed = document.getElementById('modalSeed');
    if (seed && Globals.gameData.showSeed == true) seed.innerText = `Seed: ${Globals.seed || ''}`;
    const overlayEl = Globals.elements.overlay;

    // Configure Buttons for Pause
    overlayEl.querySelector('#continueBtn').style.display = '';
    overlayEl.querySelector('#continueBtn').innerText = "Continue (Enter)";

    overlayEl.querySelector('#restartBtn').style.display = '';

    // Show New Run Button
    const newRunBtn = overlayEl.querySelector('#newRunBtn');
    if (newRunBtn) {
        newRunBtn.style.display = '';
        newRunBtn.innerText = "New Run (9)";
    }

    // Show Main Menu Button
    const menuBtn = overlayEl.querySelector('#menuBtn');
    menuBtn.style.display = '';
    menuBtn.innerText = "Main Menu (M)";
}

export function updateSFXToggle() {
    // Key 8 to toggle SFX (a debug-ish option, kept off 9/0 which are new run/restart)
    if (Globals.keys['Digit8']) {
        const now = Date.now();
        // 300ms cooldown
        if (now - (Globals.lastSFXToggle || 0) > 300) {
            Globals.sfxMuted = !Globals.sfxMuted;
            log(`SFX Muted: ${Globals.sfxMuted}`);
            Globals.lastSFXToggle = now;
        }
    }
}

// initGame ignores calls while another load is running, so a key pressed during a load
// (e.g. N straight after dying) would do nothing. Wait for the load to finish first.
async function waitForInit(timeoutMs = 10000) {
    const start = Date.now();
    while (Globals.isInitializing && Date.now() - start < timeoutMs) {
        await new Promise(r => setTimeout(r, 50));
    }
}

export async function restartGame(keepItems = false, targetLevel = null) {
    await waitForInit();
    const isDebug = Globals.gameData && (
        Globals.gameData.showDebugWindow !== undefined
            ? Globals.gameData.showDebugWindow
            : (Globals.gameData.debug && Globals.gameData.debug.windowEnabled === true)
    );

    // If restarting game and not explicitly asked to keep items, reset weapons manually.
    if (!keepItems) {
        resetPuzzleRun(); // a fresh go: puzzles you solved last time aren't harder
        forgetRun();
    }

    // Trigger "Cool Teleport Effect" (Glitch Shake)
    Globals.screenShake.power = 20;
    Globals.screenShake.endAt = Date.now() + 600;
    Globals.screenShake.teleport = 1;
    SFX.restart();

    // Wait for init to complete, then auto-start
    await initGame(true, targetLevel, keepItems);
    // startGame is called by initGame internal logic (via shouldAutoStart)
}
Globals.restartGame = restartGame;

export async function newRun(targetLevel = null, keepWeapons = false) {
    await waitForInit();
    emit(EVENTS.NEW_RUN, {});
    if (!keepWeapons) {
        forgetRun();
    }

    log("Starting New Run (Fresh Seed)");
    // Generate new seed manually here before calling init (as init handles restart specially)
    // Actually, calling initGame(false) treats it as a "New Game" which generates a random seed!
    // BUT initGame(false) shows the Welcome Screen by default (shouldAutoStart check).
    // If we want to skip welcome and start immediately:

    // 1. Set seed
    const newSeed = Math.floor(Math.random() * 999999);
    Globals.setSeed(newSeed);

    // Trigger "Cool Teleport Effect" (Glitch Shake)
    Globals.screenShake.power = 20;
    Globals.screenShake.endAt = Date.now() + 600;
    Globals.screenShake.teleport = 1;
    SFX.restart();

    // CRITICAL: We must clear the input box so startGame() doesn't overwrite our new random seed with the old input value.
    const seedInput = document.getElementById('seedInput');
    if (seedInput) seedInput.value = "";

    // A new run starts from your start level (level 4 once the intro levels are beaten, the intro you're up to
    // before that), not the level you are on: that's Replay Level. Forget the level you're on so initGame
    // falls back to the start level (game.json's, with the start level unlocks applied).
    if (!targetLevel) Save.remove(KEYS.CURRENT_LEVEL);
    Globals.freshRun = true;

    // 2. Call initGame as if it's a restart (to skip welcome) but with the NEW seed already set?
    await initGame(true, targetLevel, keepWeapons);
}
Globals.newRun = newRun;

// keepLoadout: on the way to the next level, rather than back to the menu
export function goToWelcome(keepLoadout = false) {
    if (!keepLoadout) emit(EVENTS.NEW_RUN, {});
    // Cover the canvas straight away so the old room doesn't flash while the welcome level loads
    const loadingEl = document.getElementById('loading');
    if (loadingEl) loadingEl.style.display = 'flex';

    saveGameStats();
    Save.remove(KEYS.CURRENT_LEVEL);
    if (!keepLoadout) forgetRun();

    // Explicitly wipe runtime weapon objects so initGame(false) reloads them from the save
    Globals.gun = {};
    Globals.bomb = {};

    initGame(false);
}
Globals.goToWelcome = goToWelcome;

export function beginPlay() {
    log("TRACER: beginPlay Called. GameState=", Globals.gameState);

    // Prevent immediate start if we just arrived at the welcome screen (e.g. from closing credits)
    if (Date.now() - (Globals.welcomeScreenStartTime || 0) < 500) {
        log("TRACER: beginPlay blocked by debounce.");
        return;
    }

    // Check if we are in START state, then call startGame
    if (Globals.gameState === STATES.START) {
        Globals.freshRun = !Save.str(KEYS.LOADOUT_CARRIED); // (not the welcome screen between levels)
        startGame(false); // Fresh start from welcome screen
    }
}
Globals.beginPlay = beginPlay;

export function goContinue() {
    Globals.elements.overlay.style.display = 'none';

    // Adjust Timer for Pause Duration
    if (Globals.pauseStartTime > 0) {
        const pausedDuration = Date.now() - Globals.pauseStartTime;
        Globals.roomStartTime += pausedDuration; // Shift room start time forward
        log("Globals.roomStartTime shifted by " + pausedDuration + " to " + Globals.roomStartTime);
        Globals.pauseStartTime = 0;
        log("Resumed. Paused for: " + (pausedDuration / 1000).toFixed(1) + "s. Ghost Timer Adjusted.");
    }

    // If Continuing from Death (Game Over), Revive Player
    if (Globals.player.hp <= 0) {
        Globals.player.hp = 3; // Basic Revive
        updateUI();
    }

    // If Continuing from Victory, disable portal to prevent re-trigger
    if (Globals.gameState === STATES.WIN) {
        if (typeof Globals.portal !== 'undefined') Globals.portal.active = false;
    }

    // Music stopped by the pause menu comes back
    if (Globals.musicPausedByMenu) {
        Globals.musicPausedByMenu = false;
        if (!Globals.musicMuted && introMusic.paused) introMusic.play().catch(() => { });
    }

    Globals.gameState = STATES.PLAY;
}






Globals.handleUnlocks = handleUnlocks;
Globals.gameOver = gameOver; // Assign for circular dependency fix
Globals.spawnEnemy = (type, x, y, overrides = {}) => {
    import('./Entities.js').then(m => {
        m.spawnEnemyAt(type, x, y, overrides);
    });
};

export function confirmNewGame() {
    // Clear Persistence to ensure fresh start
    // Clear Persistence to ensure fresh start (Hard Reset)
    hardReset();

    location.reload();
}

export function cancelNewGame() {
    const modal = document.getElementById('newGameModal');
    if (modal) modal.style.display = 'none';
    Globals.isNewGameModalOpen = false;
}



Globals.loadRoom = initGame; // Alias for clarity
Globals.saveUnlockOverride = saveUnlockOverride;
Globals.confirmNewGame = confirmNewGame;
