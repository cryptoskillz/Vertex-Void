import { isChase } from './Chase.js';
import { permanenceUnlocked, togglePermanence } from './Permanence.js';
import { Globals } from './Globals.js';
import { STATES, DEBUG_FLAGS } from './Constants.js';
import { updateWelcomeScreen } from './UI.js';
import { updateDebugEditor, renderDebugForm } from './Debug.js';
import { toggleDebug, setDebugRenderer } from './HUD.js';
import { SFX } from './Audio.js';

// Refresh the debug form whenever the debug tools are shown
setDebugRenderer(() => renderDebugForm());
import { Globals as G } from './Globals.js'; // Short alias if needed
import { log } from './Utils.js';

export function setupInput(callbacks) {
    // Callbacks: { restartGame, goToWelcome, goContinue }

    window.addEventListener('keydown', e => {
        // IGNORE INPUT FIELDS (Prevent typing from moving player)
        // EXCEPTION: Allow Enter key to trigger start even from input
        if ((e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') && e.code !== 'Enter') return;

        // During play, Cmd/Ctrl + a key is nearly always a slip (Cmd held while pressing D brings up "bookmark
        // this page" and you die behind it). Block the ones a page is allowed to block. Kept: reload (R), the
        // developer tools (with Option/Alt), zoom (0 + -), and the ones no page can stop (W T N Q, Tab).
        if ((e.metaKey || e.ctrlKey) && Globals.gameState === STATES.PLAY && !KEEP_SHORTCUTS.has(e.code) && !e.altKey) e.preventDefault();

        // IGNORE BROWSER SHORTCUTS (Prevent Ctrl+R from also triggering game restart)
        if (e.metaKey || e.ctrlKey || e.altKey) return;

        // Update Key State
        Globals.keys[e.code] = true;
        if (e.code === 'Space') Globals.spaceHeld = true;

        // Debug Log for key input
        if (e.code === 'Space') {
            console.log("Input.js: SPACE key DOWN");
        }

        // Debug tools on/off: the ` key, under Esc, out of the way of play (the DEBUG button does the same)
        if (e.code === 'Backquote' && !e.repeat) {
            toggleDebug();
        }

        // Game Over / Win States
        if (Globals.gameState === STATES.GAMEOVER) {
            if (e.code === 'Enter') callbacks.goToWelcome();
            if (e.code === 'Digit0') callbacks.restartGame(); // Restart (0)
            if (e.code === 'Digit9') callbacks.newRun(); // matches the "New Run (9)" button

            // "Revive" hack (C / M)
            if (e.code === 'KeyM' || e.code === 'KeyC') {
                callbacks.goContinue();
            }
        }
        else if (Globals.gameState === STATES.WIN) {
            if (e.code === 'Enter') callbacks.goToWelcome();
            if (e.code === 'KeyC' || e.code === 'KeyM') callbacks.goContinue();
            if (e.code === 'Digit0') callbacks.restartGame(); // Restart (0)
        }
        else if (Globals.gameState === STATES.GAMEMENU) {
            // Already paused: P does nothing but say so (Continue is C or Enter)
            if (e.code === 'KeyP') {
                Globals.keys['KeyP'] = false;
                if (!e.repeat) SFX.cantDoIt();
            }
            if (e.code === 'KeyC' || e.code === 'Enter') {
                callbacks.goContinue();
            }
            if (e.code === 'Digit0') callbacks.restartGame(); // Restart (0)
            if (e.code === 'KeyM') callbacks.goToWelcome();
        }
        else if (Globals.gameState === STATES.PLAY) {
            // Portal Modal Override
            if (Globals.portal && Globals.portal.warningActive) {
                if (e.code === 'Enter' || e.code === 'Space') {
                    if (window.confirmPortalTransition) window.confirmPortalTransition();
                    return;
                }
                if (e.code === 'Escape') {
                    if (window.cancelPortalTransition) window.cancelPortalTransition();
                    return;
                }
            }

            // Pause Game
            if (e.code === 'KeyP' || e.code === 'Escape') {
                // Prevent pause if Ghost is hunting
                if (Globals.ghostSpawned && !isChase()) return;

                if (callbacks.goPause) callbacks.goPause();
            }
        }
        else if (Globals.gameState === STATES.BANK) {
            if (e.code === 'KeyD') {
                const amt = document.getElementById('bankAmount') ? document.getElementById('bankAmount').value : 0;
                if (window.bankDeposit) window.bankDeposit(amt);
            }
            if (e.code === 'KeyW') {
                const amt = document.getElementById('bankAmount') ? document.getElementById('bankAmount').value : 0;
                if (window.bankWithdraw) window.bankWithdraw(amt);
            }
            if (e.code === 'KeyC' && window.bankConvert) window.bankConvert();
            if (e.code === 'Escape' || e.code === 'Enter') {
                if (window.bankClose) window.bankClose();
            }
        }
        else if (Globals.gameState === STATES.START) {
            // Allow Arrow Keys for char select (handled in handleGlobalInputs, but prevent start on them?)
            // Also prevent Music/SFX toggles (7/8) from starting game
            if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'Digit7' || e.code === 'Digit8') return;

            // Any other key starts game
            // Any other key starts game
            // Trigger Delete Save Modal on N (as requested)
            if (e.code === 'KeyN') {
                const modal = document.getElementById('newGameModal');
                if (modal) {
                    modal.style.display = 'flex';
                    Globals.isNewGameModalOpen = true;
                }
                return;
            }

            if (e.code === 'Digit5' && permanenceUnlocked() && !Globals.isNewGameModalOpen) {
                togglePermanence();
                updateWelcomeScreen();
                return;
            }

            if (e.code === 'KeyP') {
                // Let handleGlobalInputs handle it, or call here
                return; // Allow propagation to handleGlobalInputs?
            }

            // Handle Modal Inputs
            if (Globals.isNewGameModalOpen) {
                if (e.code === 'KeyD') {
                    // CONFIRM DELETE
                    if (callbacks.confirmNewGame) callbacks.confirmNewGame();
                }
                if (e.code === 'Escape' || e.code === 'Enter') {
                    // CANCEL
                    if (callbacks.cancelNewGame) callbacks.cancelNewGame();
                }
                return; // Block other inputs while modal is open
            }

            if (Globals.beginPlay) Globals.beginPlay();
        }
    });

    window.addEventListener('keyup', e => {
        // ALWAYS CLEAR (Prevent sticking even if focus changed)
        Globals.keys[e.code] = false;
        if (e.code === 'Space') Globals.spaceHeld = false;
    });

    window.addEventListener('blur', () => {
        Globals.keys = {};
        Globals.spaceHeld = false;
        pauseIfPlaying();
    });
    // Away from the game (another tab, another window, a browser dialog): it pauses, so nothing kills you meanwhile
    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseIfPlaying(); });
}

const KEEP_SHORTCUTS = new Set(['KeyR', 'KeyW', 'KeyT', 'KeyN', 'KeyQ', 'Tab', 'Digit0', 'Equal', 'Minus']);

export function pauseIfPlaying() {
    if (Globals.gameState !== STATES.PLAY || Globals.portal?.transitioning) return;
    Globals.gameMenu?.();
}

// Polling Handler (called in Game Loop)
export function handleGlobalInputs(callbacks) {
    const isDebug = Globals.gameData && (
        Globals.gameData.showDebugWindow !== undefined
            ? Globals.gameData.showDebugWindow
            : (Globals.gameData.debug && Globals.gameData.debug.windowEnabled === true)
    );

    // Restart (0) - kept off the letter keys so it can't be hit by accident during play
    if (Globals.keys['Digit0']) {
        // BUT if Ghost is SPAWNED (Hunting) in PLAY state, do NOT handle here (let Game.js handle trap)
        if (Globals.ghostSpawned && !isChase()) return;

        // Allow Restart in PLAY, GAMEOVER, WIN, MENU, GHOSTKILLED
        if (Globals.gameState === STATES.PLAY || Globals.gameState === STATES.GAMEOVER || Globals.gameState === STATES.WIN || Globals.gameState === STATES.GAMEMENU || Globals.ghostKilled) {

            // PRODUCTION MODE: 0 -> Start Level
            if (!isDebug) {
                const startLevel = Globals.gameData && Globals.gameData.startLevel;
                // keepItems = false, targetLevel = startLevel
                callbacks.restartGame(false, startLevel || null);
            } else {
                // DEBUG MODE: 0 -> Restart Current Level (Default)
                callbacks.restartGame();
            }
            return true;
        }
    }

    // New Run (Y) - Restart on Level 4 (Debug Only?)
    // User requested "T & Y do nothing if debug not active"
    if (isDebug && Globals.keys['KeyY']) {
        log("New Run key pressed (Y). Target: Level 4.");
        if (Globals.ghostSpawned && !isChase()) return;
        Globals.gameState = STATES.START;
        if (callbacks.newRun) {
            log("Calling newRun('levels/4.json', true)...");
            callbacks.newRun('levels/4.json', true).catch(err => console.error("newRun failed:", err));
            return true;
        }
    }

    // New Run (9) - same as the "New Run (9)" button: fresh seed, and no weapons from this run.
    // It was N, but N sits next to B (bomb) and got hit by accident. Not on the welcome screen
    // and not on game over (the keydown handler in setupInput already handles 9 there).
    if (Globals.keys['Digit9']) {
        if (Globals.ghostSpawned && !isChase()) return; // the ghost won't let you leave (Game.js answers)
        if (Globals.gameState === STATES.PLAY || Globals.gameState === STATES.WIN || Globals.gameState === STATES.GAMEMENU || Globals.ghostKilled) {
            Globals.keys['Digit9'] = false;
            if (callbacks.newRun) {
                log("New Run key pressed (9).");
                callbacks.newRun().catch(err => console.error("newRun failed:", err));
                return true;
            }
        }
    }
    // Main Menu
    if (Globals.keys['KeyM']) {
        if (Globals.gameState === STATES.GAMEOVER || Globals.gameState === STATES.WIN || Globals.gameState === STATES.GAMEMENU) {
            callbacks.goToWelcome();
            return true;
        }
    }

    // Player Selection (Only in Menu)
    const now = Date.now();
    if (Globals.gameState === STATES.START || Globals.gameState === STATES.GAMEMENU) {
        if (Globals.keys['ArrowRight']) {
            if (now - (Globals.lastInputTime || 0) > 200) {
                Globals.selectedPlayerIndex = (Globals.selectedPlayerIndex + 1) % Globals.availablePlayers.length;
                updateWelcomeScreen();
                Globals.lastInputTime = now;
            }
        }
        if (Globals.keys['ArrowLeft']) {
            if (now - (Globals.lastInputTime || 0) > 200) {
                Globals.selectedPlayerIndex = (Globals.selectedPlayerIndex - 1 + Globals.availablePlayers.length) % Globals.availablePlayers.length;
                updateWelcomeScreen();
                Globals.lastInputTime = now;
            }
        }
    }

    return false;
}
