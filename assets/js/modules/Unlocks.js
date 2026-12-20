// Unlocks.js - Unlocks: the unlock queue shown after a level, and saving unlock overrides to game data.
// Moved out of Game.js unchanged (Dec 2026).
import { Globals } from './Globals.js';
import { log } from './Utils.js';
import { SFX, introMusic, fadeIn } from './Audio.js';
import { Save, KEYS, getUnlockedIds, saveUnlockedIds, getUnlocks, saveUnlocks } from './Persistence.js';

// Music and sound effects play from the moment they are unlocked. Both are muted for as long as they are locked.
// track: switch to this one, if something else is loaded
// forGood: false is the maze's loan (Maze.js giveMusic): on for this level only, nothing saved
export function turnOnMusic(track = null, { forGood = true } = {}) {
    const ids = getUnlockedIds();
    if (forGood && !ids.includes('music')) saveUnlockedIds([...ids, 'music']);
    Globals.gameData.music = true;
    Globals.musicMuted = false;
    if (forGood) Save.set(KEYS.MUSIC_MUTED, 'false');
    const file = src => (src || '').split('/').pop().split('?')[0];
    if (track && file(introMusic.src) !== file(track)) introMusic.src = track;
    fadeIn(introMusic, 2000);
}

export function turnOnSound() {
    Globals.gameData.soundEffects = true;
    Globals.sfxMuted = false;
    SFX.coin();
}

export async function handleUnlocks(unlockKeys) {
    Globals.handleUnlocks = handleUnlocks; // Expose for Entities
    if (Globals.isUnlocking) return Promise.resolve();
    Globals.isUnlocking = true;
    Globals.unlockQueue = [...unlockKeys]; // Copy

    // Create Unlock UI if not exists
    let unlockEl = document.getElementById('unlock-overlay');
    if (!unlockEl) {
        unlockEl = document.createElement('div');
        unlockEl.id = 'unlock-overlay';
        unlockEl.style.cssText = `
            position: fixed; top: 0; left: 0; width: 100%; height: 100%;
            background: rgba(0,0,0,0.9); display: none; flex-direction: column;
            align-items: center; justify-content: center; z-index: 2000; color: white;
            font-family: monospace; text-align: center;
        `;
        document.body.appendChild(unlockEl);
    }

    // Process first unlock and return the promise so Entities.js waits
    return showNextUnlock();
}

export async function showNextUnlock() {
    return new Promise(async (resolve) => {
        const unlockEl = document.getElementById('unlock-overlay');
        if (Globals.unlockQueue.length === 0) {
            // All Done -> Proceed to Victory
            unlockEl.style.display = 'none';
            Globals.isUnlocking = false;
            Globals.keys = {}; // Clear inputs to prevent stuck movement after modal closes

            resolve();
            return;
        }

        let key = Globals.unlockQueue.shift();
        if (key.startsWith('/')) key = key.substring(1);

        // Try to fetch unlock data
        try {
            // Handle "victory" specially or just ignore if file missing (user deleted it)
            // If file is missing, fetch throws or returns 404
            const res = await fetch(`json/rewards/unlocks/${key}.json`);
            if (res.ok) {
                const data = await res.json();

                // Save Persistent Override (if applicable)
                if (data.json && data.attr && data.value !== undefined) {
                    saveUnlockOverride(data.json, data.attr, data.value);
                }

                // CHECK HISTORY: Skip if already unlocked
                const history = getUnlockedIds();
                if (history.includes(key)) {
                    log(`Skipping already unlocked: ${key}`);
                    showNextUnlock().then(resolve);
                    return;
                }

                // Add to history now (or after OK? better now to prevent loop if crash)
                history.push(key);
                saveUnlockedIds(history);

                if (data.unlock === 'music') turnOnMusic();
                if (data.unlock === 'soundEffects') turnOnSound();

                // Render
                unlockEl.innerHTML = `
                    <h1 style="color: gold; text-shadow: 0 0 10px gold;">UNLOCKED!</h1>
                    <h2 style="font-size: 2em; margin: 20px;">${data.name || key}</h2>
                    
                    <p style="font-size: 1.5em; margin: 20px 0; color: #3498db;">Game Info</p>
                    <div style="color: #ccc; font-family: monospace; text-align: left; display: inline-block; margin: 0 auto;">
                         <p>Seed: <span style="color: #95a5a6">${Globals.seed || 'Unknown'}</span></p>
                    </div>

                    <p style="font-size: 1.2em; color: #aaa;">${data.description || "You have unlocked a new feature!"}</p>
                    <p style="font-size: 1.5em; margin: 20px 0; color: #3498db;">Design & Code</p>
                    <p style="color: #ccc;">Cryptoskillz</p>
                    <div style="margin-top: 40px; padding: 10px 20px; border: 2px solid white; cursor: pointer; display: inline-block;" id="unlock-ok-btn">
                        CONTINUE (Enter)
                    </div>
                `;
                unlockEl.style.display = 'flex';

                // SFX??
                if (window.SFX && SFX.coin) SFX.coin(); // Reuse coin sound for now

                // Handler for click/key
                const proceed = () => {
                    window.removeEventListener('keydown', keyHandler);
                    document.getElementById('unlock-ok-btn').removeEventListener('click', proceed);
                    showNextUnlock().then(resolve); // Recursion for next item
                };

                const keyHandler = (e) => {
                    if (e.code === 'Enter' || e.code === 'Space') {
                        proceed();
                    }
                };

                document.getElementById('unlock-ok-btn').addEventListener('click', proceed);
                window.addEventListener('keydown', keyHandler);

            } else {
                console.warn(`Unlock file not found for: ${key}`);
                showNextUnlock().then(resolve); // Skip if not found
            }
        } catch (e) {
            console.warn(`Failed to load unlock: ${key}`, e);
            showNextUnlock().then(resolve); // Skip on error
        }
    });
}

export function saveUnlockOverride(file, attr, value) {
    try {
        const store = getUnlocks();
        if (!store[file]) store[file] = {};

        // Handle dot notation for nested attributes (e.g., "ghost.spawn")
        const parts = attr.split('.');
        let current = store[file];

        for (let i = 0; i < parts.length - 1; i++) {
            const part = parts[i];
            if (!current[part] || typeof current[part] !== 'object') {
                current[part] = {};
            }
            current = current[part];
        }

        current[parts[parts.length - 1]] = value;

        saveUnlocks(store);
        log(`Saved Unlock Override: ${file} -> ${attr} = ${value}`);

        // IMMEDIATE UPDATE: If this is for game.json, update Globals.gameData too!
        if (file === 'game.json' || file === 'game') {
            if (Globals.gameData) {
                // handle nested? For now, attr is usually top level like "showTimer"
                // But could be "ghost.spawn".
                const parts = attr.split('.');
                let current = Globals.gameData;
                for (let i = 0; i < parts.length - 1; i++) {
                    if (!current[parts[i]]) current[parts[i]] = {};
                    current = current[parts[i]];
                }
                current[parts[parts.length - 1]] = value;
                log(`Updated Globals.gameData.${attr} = ${value}`);
            }
        }
    } catch (e) {
        console.error("Failed to save unlock persistence", e);
    }
}
