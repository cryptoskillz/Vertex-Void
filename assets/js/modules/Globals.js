import { Save, KEYS } from './Storage.js';
export const Globals = {
    // DOM / Context
    canvas: null,
    ctx: null,
    mapCanvas: null,
    mctx: null,
    statsPanel: null,
    usedBed: false,

    randomGreenMinCount: 1,
    randomGreenMaxCount: 100,
    randomGreenPerAward: 30,

    // UI Elements
    elements: {

    },

    //game counters
    playerDeathCount: Save.int(KEYS.LEGACY_STATS.playerDeathCount),
    playerDeathSessionCount: 0,

    killEnemyCount: Save.int(KEYS.LEGACY_STATS.killEnemyCount),
    killEnemySessionCount: 0,

    killBossCount: Save.int(KEYS.LEGACY_STATS.killBossCount),
    killBossSessionCount: 0,

    // New Counters
    perfectRoomCount: Save.int(KEYS.LEGACY_STATS.perfectRoomCount),
    perfectRoomSessionCount: 0,

    speedyBonusCount: Save.int(KEYS.LEGACY_STATS.speedyBonusCount),
    speedyBonusSessionCount: 0,

    gameBeatCount: Save.int(KEYS.LEGACY_STATS.gameBeatCount),
    gameBeatSessionCount: 0,

    ghostTimeSurvived: Save.int(KEYS.LEGACY_STATS.ghostTimeSurvived),
    ghostTimeSessionSurvived: 0,

    // Stats (Persisted)
    NumberOfRuns: Save.int(KEYS.NUMBER_OF_RUNS),
    NumberOfSessionRuns: 0,
    SessionRunTime: 0,
    BestRunTime: Save.int(KEYS.BEST_RUN_TIME),






    // Audio
    audioCtx: null,
    musicMuted: false,
    sfxMuted: false,

    // Methods
    restartGame: null,
    handleUnlocks: null,

    // Game Logic
    gameState: 0, // Will correspond to STATES.START
    gameData: { perfectGoal: 3 }, // Default config
    perfectStreak: 0,
    noDamageStreak: 0,
    shooterStreak: 0,
    pacifistStreak: 0, // locked rooms left without killing anything (Rooms.js)
    killsInRoom: 0,

    // Entities
    player: {
        x: 300, y: 200, speed: 4, hp: 3, roomX: 0, roomY: 0,
        inventory: { keys: 0, bombs: 0, redShards: 0, greenShards: 0 },
        size: 20
    },
    availablePlayers: [],
    selectedPlayerIndex: 0,

    // Arrays
    bullets: [],
    particles: [],
    enemies: [],
    bombs: [],
    keys: {}, // Input keys
    groundItems: [],
    chests: [],
    floatingTexts: [],
    spaceHeld: false, // Space is physically down (keys.Space is cleared by whatever uses it)
    debugLogs: [],

    // Weapon Configs (Runtime)
    gun: {},
    bomb: {},

    // Templates
    roomTemplates: {},
    enemyTemplates: {},
    allItemTemplates: [], // Cache array or object? logic.js used allItemTemplates as array sometimes, but also itemTemplates as object? Reference Debug.js use: allItemTemplates (array).
    itemTemplates: {}, // Map for lookup


    // Level
    levelMap: {},
    roomData: {},
    visitedRooms: {},

    // Path Generation
    goldenPath: [],
    goldenPathIndex: 0,
    goldenPathFailed: false,
    roomTurn: 0, // degrees the room is turned by on screen
    wrongTurns: 0, // wrong doors taken in this maze
    bossCoord: null,

    // Logic Flags
    bossKilled: false,
    ghostKilled: false,

    // Unlock Queue
    foundUnlocks: [],

    // Lore
    loreData: null,
    speechData: null, // Saw this in outline earlier

    // State Flags
    isInitializing: false,
    isGameStarting: false,
    isUnlocking: false,
    isRestart: false,

    roomFreezeUntil: 0,
    bossIntroEndTime: 0,
    roomIntroEndTime: 0,
    // Run Timer
    runStartTime: 0,
    runElapsedTime: 0,
    levelSplits: [],
    levelStartTime: 0,

    perfectStreak: 0,
    pauseStartTime: 0,
    lastMusicToggle: 0,
    unlockQueue: [],

    // Runtime Counters/Flags
    gameLoopStarted: false,
    ghostSpawned: false,
    ghostRoomShrinkCount: false,
    wasRoomLocked: false,
    bombsInRoom: 0,
    bombsInRoom: 0,
    bulletsInRoom: 0,
    hitsInRoom: 0, // Added
    screenShake: { power: 0, endAt: 0, teleport: 0 },
    ghostEntry: null, // Added
    roomShrinkSize: 0, // Decreases playable area when Ghost is active

    // Special Entities
    portal: { active: false, x: 0, y: 0, scrapping: false },

    // RNG
    seed: null,
    rngState: 0,

    setSeed: function (s) {
        // String to hash or number
        let h = 2166136261 >>> 0;
        let str = s.toString();
        for (let i = 0; i < str.length; i++) {
            h = Math.imul(h ^ str.charCodeAt(i), 16777619);
        }
        this.rngState = h >>> 0;
        this.seed = s;
    },

    random: function () {
        if (this.seed === null) {
            // Fallback to Math.random if no seed set (should set seed though)
            return Math.random();
        }
        // Mulberry32
        let t = this.rngState += 0x6D2B79F5;
        t = Math.imul(t ^ t >>> 15, t | 1);
        t ^= t + Math.imul(t ^ t >>> 7, t | 61);
        this.rngState = t >>> 0; // update state
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    },

    // Setup Function
    initDOM: function () {
        this.canvas = document.getElementById('gameCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.mapCanvas = document.getElementById('minimapCanvas');
        this.statsPanel = document.getElementById('stats-panel');

        this.seed = document.getElementById('seed');
        this.mctx = this.mapCanvas ? this.mapCanvas.getContext('2d') : null;

        // Initialize AudioContext
        if (!this.audioCtx) {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        }

        const ids = ['welcome', 'overlay', 'perfect']; // perfect: the big banner (key bonus, ghost bonus, rush waves)
        /*
                const ids = ['welcome', 'hp', 'keys', 'room', 'overlay', , 'ui', 'perfect',
                    'stats', 'perfect-count', 'nodamage-count', 'shooter-count',
                    'roomName', 'bombs', 'ammo', 'gun',
                    'debug-select', 'debug-form', 'debug-panel', 'debug-log', 'timer',
                    't-min', 't-sec', 't-ms', 'bankModal', 'bankInvVal', 'bankVaultVal'];
        */
        ids.forEach(id => {
            // camelCase conversion for property name
            let prop = id.replace(/-([a-z])/g, (g) => g[1].toUpperCase());
            //leave this for debugging but its a bumch of naughty hacks once it is been refactored we can remove.
            // Manual overrides for specific counters to match Game.js expectation
            //if (id === 'nodamage-count') prop = 'nodamage';
            //if (id === 'shooter-count') prop = 'shooter';
            /*
            const key = prop === 'debugSelect' ? 'debugSelect' :
                prop === 'debugForm' ? 'debugForm' :
                    prop === 'debugPanel' ? 'debugPanel' :
                        prop === 'debugLog' ? 'debugLog' : prop;
            */
            this.elements[prop] = document.getElementById(id);
        });


        // Initialize Debug Log Visibility from Storage
        if (this.elements.debugLog) {
            try {
                const saved = Save.json(KEYS.GAME_DATA, {});
                // Default to true if not set (or match game.json default which is true)
                // Hidden until the debug tools are shown (HUD.js applyDebugVisibility decides after game.json loads)
                this.elements.debugLog.style.display = 'none';
            } catch (e) { console.warn("Failed to load debug log state", e); }
        }
    }
};
