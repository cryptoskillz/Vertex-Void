const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// Put an enemy in the room, start its speedy clock `ago` ms back, then kill it
async function clearIn(page, ago) {
    await page.evaluate(async (ago) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const En = await import('/assets/js/modules/Enemies.js');
        Globals.gameData.showSpeedyTimer = true;
        Object.assign(Globals.roomData, { cleared: false, speedGoal: 5000, _clearMs: undefined, _speedy: undefined }); Globals.gameData.showSpeedyTimer = window.__noSpeedy ? false : true;
        Globals.enemies = [];
        En.spawnEnemyAt('grunt', 100, 100);
        Globals.roomFreezeUntil = Date.now() - ago;
        Globals.enemies.forEach(e => { e.hp = 0; e.isDead = true; });
    }, ago);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.roomData.cleared)).toBe(true);
    return page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return { speedy: !!Globals.roomData._speedy, ms: Globals.roomData._clearMs, records: JSON.parse(localStorage.getItem('vv_speedy_records') || '{}') };
    });
}

test('speedy bonus: the timer stops, glows, and the time is kept as the record', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500); // let the start room settle
    await page.evaluate(() => localStorage.removeItem('vv_speedy_records'));

    const first = await clearIn(page, 2000);
    expect(first.speedy).toBe(true);
    const record = Object.values(first.records)[0];
    expect(record).toBe(first.ms);

    // The timer has stopped, glows green and shows the best time
    const timer = page.locator('#speedy-timer');
    await expect(timer).toHaveClass(/hud-won/);
    const shown = await page.locator('#st-val').textContent();
    await page.waitForTimeout(600);
    expect(await page.locator('#st-val').textContent()).toBe(shown);
    await expect(page.locator('#st-best')).toHaveText(/^BEST 0[12]\.\d\d$/);

    // A slower clear still earns the bonus but keeps the old record; a faster one beats it
    const slower = await clearIn(page, 3500);
    expect(slower.speedy).toBe(true);
    expect(Object.values(slower.records)[0]).toBe(record);
    const faster = await clearIn(page, 1500);
    expect(Object.values(faster.records)[0]).toBe(faster.ms);

    // Too slow: no bonus, and the timer stops at zero
    const late = await clearIn(page, 7000);
    expect(late.speedy).toBe(false);
    await expect(timer).toHaveClass(/hud-spent/);
    await expect(timer).not.toHaveClass(/hud-won/);
    await expect(page.locator('#st-val')).toHaveText('00.00');
});

test('no Speedy Timer unlock, no speedy bonus', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    await page.evaluate(() => { window.__noSpeedy = true; });
    const r = await clearIn(page, 1000);
    expect(r.speedy).toBe(false);
});
