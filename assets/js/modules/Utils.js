import { Globals } from './Globals.js';
import { CONFIG, DEBUG_FLAGS } from './Constants.js';
import { SFX } from './Audio.js';

export function log(...args) {


    // Console Log
    if (Globals.gameData && Globals.gameData.debug && Globals.gameData.debug.showConsole) {
        console.log(...args);
    }

    // Visual Log Gate: Check gameData first, fallback to FLags
    const showVisual = (Globals.gameData && Globals.gameData.debug && Globals.gameData.debug.log !== undefined)
        ? Globals.gameData.debug.log
        : DEBUG_FLAGS.LOG;

    if (!showVisual) return;

    // In-Game Log
    const msg = args.map(a => (typeof a === 'object') ? JSON.stringify(a) : String(a)).join(' ');
    Globals.debugLogs.push(`[${new Date().toLocaleTimeString()}] ${msg}`);

    if (Globals.debugLogs.length > CONFIG.MAX_DEBUG_LOGS) {
        Globals.debugLogs.shift();
    }

    // Update DOM if visible
    const debugLogEl = document.getElementById('debug-log');
    if (debugLogEl) {
        // Optimization: Debounce or only update if visible?
        // For now, simpler port.
        const line = document.createElement('div');
        line.innerText = `[${new Date().toLocaleTimeString()}] ${msg}`;
        line.style.borderBottom = "1px solid #333";
        debugLogEl.appendChild(line);
        debugLogEl.scrollTop = debugLogEl.scrollHeight;

        while (debugLogEl.childElementCount > CONFIG.MAX_DEBUG_LOGS) {
            debugLogEl.removeChild(debugLogEl.firstChild);
        }
    }
}

export function deepMerge(target, source) {
    const isObject = (obj) => obj && typeof obj === 'object';

    if (!isObject(target) || !isObject(source)) {
        return source;
    }

    Object.keys(source).forEach(key => {
        const targetValue = target[key];
        const sourceValue = source[key];

        if (Array.isArray(targetValue) && Array.isArray(sourceValue)) {
            target[key] = sourceValue; // Arrays: Replace (simplest for config)
        } else if (isObject(targetValue) && isObject(sourceValue)) {
            target[key] = deepMerge(Object.assign({}, targetValue), sourceValue);
        } else {
            target[key] = sourceValue;
        }
    });

    return target;
}

// The name of a pad button, as printed on the pad in use: A/B/X/Y on Xbox and Nintendo pads
// (Gamepad.js swaps a Nintendo pad's buttons so A is always the one marked A), shapes on PlayStation
// (and the touch controls' own names: Touch.js)
const PAD_NAMES = { playstation: { A: '✕', B: '◯', X: '□', Y: '△' }, touch: { A: 'USE', B: 'BOMB' } };
export const padButton = name => PAD_NAMES[Globals.padStyle]?.[name] || name;

// A prompt that names a key, said for the pad when the pad is what you last used ("Press SPACE" → "Press A")
export function keyText(text) {
    if (!Globals.usingPad || typeof text !== 'string') return text;
    return text.replace(/\bspace\b/gi, padButton('A'));
}

export function spawnFloatingText(x, y, text, color = "white", type = "normal", target = null) {
    text = keyText(text);
    let life = 1.0;
    let actualType = type;

    // Support numeric duration passed as type
    if (typeof type === 'number') {
        life = type;
        actualType = 'normal';
    } else {
        actualType = type;
    }

    // Speech bubbles: Static, longer life
    const isSpeech = actualType === 'speech';

    // throttle: if text exists, don't spawn another immediately 
    // (unless we want stacking? For now, keep existing logic to prevent spam)
    // Speech bubbles don't hold back game messages, or chatty ghosts would hide "No House Key!"
    if (Globals.floatingTexts.some(ft => isSpeech || ft.type !== 'speech')) {
        return;
    }

    // Speech stays up long enough to read: 2.5s plus a bit per character, at most 5s
    const speechSeconds = isSpeech ? Math.min(5, 2.5 + String(text).length * 0.05) : 0;

    Globals.floatingTexts.push({
        x: x,
        y: y,
        text: text,
        color: color,
        type: actualType,
        life: life,
        decay: isSpeech ? 1 / (speechSeconds * 60) : 0.02,
        vy: isSpeech ? -0.5 : (typeof type === 'number' ? 0 : -1), // Speech floats slower; timed prompts stay put to be read
        target: target // Store target for following
    });
}
export function generateLore(enemy) {
    if (!Globals.loreData) return null;

    // Skip Bosses - they have their own names defined in JSON
    if (enemy.type === 'boss' || enemy.type === 'miniboss' || enemy.isBoss) return null;

    const prefix = Globals.loreData.prefixes[Math.floor(Globals.random() * Globals.loreData.prefixes.length)];

    let firstName, surname, nickname, displayName, fullName, title;
    let isUnique = false;
    let attempts = 0;

    while (!isUnique && attempts < 20) {
        // 1. Name Parts
        firstName = Globals.loreData.firstNames[Math.floor(Globals.random() * Globals.loreData.firstNames.length)];

        // 2. Surname by Shape
        const shape = enemy.shape ? enemy.shape.toLowerCase() : 'default';
        const surnames = Globals.loreData.surnames[shape] || Globals.loreData.surnames['default'];
        const surnameList = (surnames && surnames.length > 0) ? surnames : Globals.loreData.surnames['default'];
        surname = surnameList[Math.floor(Globals.random() * surnameList.length)];

        // 3. Nickname by Stats
        nickname = "";
        let pool = [];
        if (enemy.speed > 3) pool.push('speed');
        if (enemy.hp > 5) pool.push('hp');
        if (enemy.damage > 2) pool.push('damage');
        if (enemy.size > 30) pool.push('size');
        if (enemy.size < 20) pool.push('tiny');
        if (enemy.alwaysAngry) pool.push('angry');

        if (pool.length === 0) pool = ['speed', 'hp'];

        const cat = pool[Math.floor(Globals.random() * pool.length)];
        const nicks = Globals.loreData.nicknames[cat] || [];
        if (nicks.length > 0) {
            nickname = nicks[Math.floor(Globals.random() * nicks.length)];
        }

        // 4. Randomize Display Format
        let options = [
            { type: 'first', val: firstName },
            { type: 'full', val: `${firstName} ${surname}` },
            { type: 'formal_sur', val: `${prefix} ${surname}` },
            { type: 'formal_full', val: `${prefix} ${firstName} ${surname}` }
        ];

        if (nickname) {
            options.push({ type: 'nick', val: nickname });
            options.push({ type: 'nick_mid', val: `${firstName} "${nickname}" ${surname}` });
        }

        const selected = options[Math.floor(Globals.random() * options.length)];
        displayName = selected.val;
        fullName = `${prefix} ${firstName} ${surname}`;
        title = `${nickname} ${firstName}`;

        // Ensure Uniqueness within current room enemies
        isUnique = true;
        if (Globals.enemies) {
            for (let e of Globals.enemies) {
                if (e !== enemy && e.lore) {
                    if (e.lore.displayName === displayName || e.lore.fullName === fullName || e.lore.title === title) {
                        isUnique = false;
                        break;
                    }
                }
            }
        }
        attempts++;
    }

    return {
        fullName: fullName,
        nickname: nickname,
        displayName: displayName, // Use this for rendering
        title: title
    };
}

export function triggerSpeech(enemy, type, forceText = null, bypassCooldown = false) {
    const speechData = Globals.speechData;
    if ((!speechData && !forceText) || enemy.isDead) return;
    if (enemy.ownLines) return; // it has lines of its own (the ghost at the end of the boss rush): one voice at a time

    const now = Date.now();
    // Cooldown Check (5 seconds), ignored if forced text or bypass flag is set
    if (!forceText && !bypassCooldown && enemy.lastSpeechTime && now - enemy.lastSpeechTime < 5000) {
        return;
    }

    // Probability Checks (unless forced)
    if (!forceText && !bypassCooldown) {
        if (type === 'idle' && Globals.random() > 0.001) return; // Low chance for idle
        if (type === 'hit' && Globals.random() > 0.3) return; // 30% chance on hit
    }

    let text = forceText;

    if (!text && speechData) {
        let pool = [];

        // SPECIAL ENEMY OVERRIDE (Ghost, etc.)
        if (enemy.special) {
            if (speechData.types && speechData.types[type]) {
                pool = speechData.types[type];
            }
            else if (speechData.types && speechData.types[enemy.type]) {
                pool = speechData.types[enemy.type];
            }
        }
        // STANDARD LOGIC
        else {
            // 2. Mood
            if (type === 'angry' && speechData.moods && speechData.moods.angry) {
                pool = speechData.moods.angry;
            }
            // 3. Event Type
            else if (speechData.events && speechData.events[type]) {
                pool = speechData.events[type];
            }
            // 4. Enemy Type Specific
            else if (enemy.type && speechData.types && speechData.types[enemy.type]) {
                if (Globals.random() < 0.5) pool = speechData.types[enemy.type];
            }

            // 5. General Fallback
            if (!pool || pool.length === 0) {
                pool = speechData.general || ["..."];
            }
        }

        // Pick Random
        if (pool && pool.length > 0) {
            text = pool[Math.floor(Globals.random() * pool.length)];
        }
    }

    if (text) {
        // Trigger SFX for Ghost & Uppercase
        if (enemy.type === 'ghost') {
            SFX.ghostSpeak();
        }

        spawnFloatingText(enemy.x, enemy.y - enemy.size - 20, text, "black", "speech", enemy);
        enemy.lastSpeechTime = now;
    }
}

// A line said once at a moment ("entry" when it shows up, "death" as it dies), always shown: no cooldown, no
// chance, and it takes over from any other speech bubble. The enemy's own JSON "speech": { "entry": [...],
// "death": [...] } wins; bosses and mini bosses fall back on speech.json types "boss_entry" / "boss_death".
export function sayLine(enemy, kind) {
    if (!enemy || enemy.ownLines || enemy.partOf || enemy.spawner || Globals.roomData?._finale) return; // (the boss rush's ghost talks alone)
    const own = enemy.speech?.[kind];
    let pool = Array.isArray(own) ? own : (typeof own === 'string' ? [own] : null);
    if (!pool && (enemy.type === 'boss' || enemy.type === 'miniboss')) {
        const types = Globals.speechData?.types || {};
        pool = types[`boss_${kind}`] || (kind === 'entry' ? types.boss : null);
    }
    if (!pool || !pool.length) return;
    const text = pool[Math.floor(Math.random() * pool.length)];

    Globals.floatingTexts = Globals.floatingTexts.filter(ft => ft.type !== 'speech');
    const seconds = Math.min(5, 2.5 + String(text).length * 0.05);
    Globals.floatingTexts.push({
        x: enemy.x, y: enemy.y - (enemy.size || 25) - 20, text, color: "black", type: 'speech',
        life: 1, decay: 1 / (seconds * 60), vy: -0.3,
        target: kind === 'death' ? null : enemy // (a dying speaker's bubble would go with it, so its last words stay where it fell)
    });
    enemy.lastSpeechTime = Date.now();
}

// Big text at the top of the screen for a couple of seconds
let bannerTimer = null;
export function showBanner(text, ms = 2000) {
    const el = Globals.elements.perfect;
    if (!el) return;
    el.innerText = text;
    el.style.display = 'block';
    el.style.animation = 'none';
    el.offsetHeight; /* trigger reflow */
    el.style.animation = null;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.style.display = 'none', ms);
}
