const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('a level runs for a few seconds (moving, shooting, bombing) without script errors', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 4);
    await page.waitForTimeout(2500); // past the room freeze
    for (const key of ['ArrowUp', 'ArrowRight', 'KeyB', 'KeyW', 'KeyD', 'ArrowDown', 'Space']) {
        await page.keyboard.down(key);
        await page.waitForTimeout(250);
        await page.keyboard.up(key);
    }
    await page.waitForTimeout(1500);
    expect(errors).toEqual([]);
});
