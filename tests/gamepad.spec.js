const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// A fake pad: tests set window.__pad.buttons[i] / axes[i] and the game reads it through getGamepads
async function fakePad(page) {
    await page.addInitScript(() => {
        window.__pad = { index: 0, connected: true, mapping: 'standard', id: 'fake pad', axes: [0, 0, 0, 0], buttons: [] };
        for (let i = 0; i < 17; i++) window.__pad.buttons.push({ pressed: false, value: 0 });
        navigator.getGamepads = () => [window.__pad];
    });
}
const press = (page, i, on = true) => page.evaluate(([i, on]) => { window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }; }, [i, on]);
const stick = (page, axes) => page.evaluate(a => { window.__pad.axes = a; }, axes);
const keys = page => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    return Object.keys(Globals.keys).filter(k => Globals.keys[k]).sort();
});
// The level can still be switching screens just after it loads, and a button held through a screen change is
// ignored until let go (on purpose), so wait until play has run for a moment before pressing anything
async function ready(page) {
    await page.waitForFunction(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        if (Globals.gameState !== 1 || Globals.isInitializing) { window.__playSince = null; return false; }
        window.__playSince = window.__playSince || performance.now();
        // (the page can reload once while the level loads: performance.now starts again then)
        return performance.now() > 1500 && performance.now() - window.__playSince > 400;
    }, null, { polling: 50 });
}
// Press a button again (let go, then press) until it has worked: right after a level loads the page can
// still reload or change screens, and a button held through a screen change is ignored until let go
async function pressUntil(page, i, check) {
    await expect.poll(async () => {
        if (await check()) return true;
        await press(page, i, false);
        await page.waitForTimeout(50);
        await press(page, i);
        await page.waitForTimeout(100);
        return check();
    }, { timeout: 10000 }).toBe(true);
}
const state = page => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState);

test('pad: left stick moves, right stick aims, A uses, B bombs', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await ready(page);
    await stick(page, [0.9, -0.8, 0, 0]);
    await expect.poll(() => keys(page)).toEqual(['KeyD', 'KeyW']);
    await stick(page, [0, 0, -0.2, 0.9]); // aim mostly down: only one arrow
    await expect.poll(() => keys(page)).toEqual(['ArrowDown']);
    await stick(page, [0, 0, 0.1, 0.1]); // a resting thumb does nothing
    await expect.poll(() => keys(page)).toEqual([]);
    await pressUntil(page, 1, async () => (await keys(page)).join() === 'KeyB');
    await press(page, 1, false);
    await expect.poll(() => keys(page)).toEqual([]);
});

test('pad: START pauses, the menu highlights Continue, and A presses it', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await playLevel(page, 1); // level 0 has no pause
    await ready(page);
    await pressUntil(page, 9, async () => await state(page) === 3); // GAMEMENU
    await press(page, 9, false);
    await expect(page.locator('#continueBtn')).toHaveClass(/pad-focus/);
    // move off Continue and back again
    await press(page, 15); await expect(page.locator('#restartBtn')).toHaveClass(/pad-focus/); await press(page, 15, false);
    await press(page, 14); await expect(page.locator('#continueBtn')).toHaveClass(/pad-focus/); await press(page, 14, false);
    await press(page, 0);
    await expect.poll(() => state(page)).toBe(1); // back in play
    // the A that pressed Continue isn't also Space in the room
    expect(await keys(page)).toEqual([]);
    await press(page, 0, false);
    await expect(page.locator('.pad-focus')).toHaveCount(0);
});

test('pad: B backs out of the pause menu', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).gameMenu());
    await expect.poll(() => state(page)).toBe(3);
    await pressUntil(page, 1, async () => await state(page) === 1);
});
