// Shared helpers: the game keeps its state in ES modules, so tests import them in the page.
const { expect } = require('@playwright/test');

async function openGame(page) {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/game.html');
    await expect(page.locator('#gameCanvas')).toBeVisible();
    // Level 0 auto-starts (sometimes with a second load straight after): wait until the game
    // has been settled in play, with no load running, for half a second
    await page.waitForFunction(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const settled = !Globals.isInitializing && Globals.gameState === 1 && Object.keys(Globals.levelMap || {}).length > 0;
        if (!settled) { window.__settledSince = null; return false; }
        window.__settledSince = window.__settledSince || Date.now();
        return Date.now() - window.__settledSince > 500;
    }, null, { polling: 50 });
    return errors;
}

// Load a level and start playing it with a fresh player
async function loadLevel(page, level) {
    // initGame ignores calls made while another init is running, so retry until the level is really loaded
    // Playwright sometimes loses the promise of a long page.evaluate and reports "Execution context was
    // destroyed" although the page never reloaded. Retry then, but only if it really is the same page.
    const mark = `load-${Date.now()}-${Math.random()}`;
    await page.evaluate(m => { window.__loadMark = m; }, mark);
    const retryIfSamePage = async (err) => {
        if (!/Execution context was destroyed/.test(err.message)) throw err;
        if (await page.evaluate(() => window.__loadMark) !== mark) throw err; // a real reload
        return false;
    };
    await expect.poll(() => page.evaluate(async (level) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const G = await import('/assets/js/modules/Game.js');
        if (Globals.isInitializing) return false;
        await G.initGame(true, `json/levels/${level}.json`, false);
        return localStorage.getItem('rogue_current_level') === `json/levels/${level}.json` && !Globals.isInitializing;
    }, level).catch(retryIfSamePage)).toBe(true);
}

async function playLevel(page, level) {
    await loadLevel(page, level);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));
}

// Pick up an item JSON (path relative to /json/) at the player's feet
async function pickUp(page, path) {
    await page.evaluate(async (path) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const data = await (await fetch('/json/' + path)).json();
        const item = { x: Globals.player.x, y: Globals.player.y, data };
        Globals.groundItems.push(item);
        await E.pickupItem(item, 0);
    }, path);
}

// Fire the boss portal with the given transition settings
async function completeLevel(page, { nextLevel, welcomeScreen }) {
    await page.evaluate(async ({ nextLevel, welcomeScreen }) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        Globals.groundItems = [];
        Object.assign(Globals.roomData, { nextLevel, welcomeScreen, completedItMate: false, unlocks: [] });
        Globals.foundUnlocks = [];
        Globals.portal.active = true;
        E.handleLevelComplete();
    }, { nextLevel, welcomeScreen });
    await page.waitForFunction(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return !Globals.isInitializing;
    });
}

async function loadout(page) {
    return page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const P = await import('/assets/js/modules/Persistence.js');
        return {
            gunType: P.gunId(),
            bombType: P.bombId(),
            pierce: Globals.gun?.Bullet?.pierce,
            damage: Globals.gun?.Bullet?.damage,
            bombName: Globals.bomb?.name,
        };
    });
}

module.exports = { openGame, loadLevel, playLevel, pickUp, completeLevel, loadout };
