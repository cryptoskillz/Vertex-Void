// The Keeper hands out the special rewards (speedy, perfect, streaks, key, ghost) with a line of his own
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('a special reward comes with one of the Keeper\'s lines, and not again straight after', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const lines = await page.evaluate(async () => (await (await fetch('/json/narration/events.json')).json()));
    for (const kind of ['speedy', 'perfect', 'noDamage', 'shooter', 'pacifist', 'key', 'ghost']) expect(lines[`bonus:${kind}`]?.length, kind).toBeGreaterThan(0);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush());
    await expect(page.locator('#narrator')).toBeHidden({ timeout: 10000 }).catch(() => {});
    await page.evaluate(async () => { const { emit, EVENTS } = await import('/assets/js/modules/Events.js'); emit(EVENTS.BONUS, { kind: 'speedy' }); });
    const speedy = lines['bonus:speedy'].map(l => l.keeper.split(' ')[0]);
    await expect.poll(() => page.locator('#narrator').innerText(), { timeout: 10000 }).toMatch(new RegExp(speedy.join('|')));
    // a second one straight after says nothing more
    const queued = await page.evaluate(async () => {
        const N = await import('/assets/js/modules/Narrator.js');
        N.hush();
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.BONUS, { kind: 'perfect' });
        await new Promise(r => setTimeout(r, 300));
        return document.getElementById('narrator')?.innerText || '';
    });
    expect(queued.trim()).toBe('');
});

test('a speedy room clear tells the Keeper', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const En = await import('/assets/js/modules/Enemies.js');
        window.__bonus = []; on(EVENTS.BONUS, ({ kind }) => window.__bonus.push(kind));
        Globals.gameData.showSpeedyTimer = true; // the speedy timer is an unlock: no bonus without it
        Object.assign(Globals.roomData, { cleared: false, speedGoal: 5000, _clearMs: undefined, _speedy: undefined });
        Globals.enemies = [];
        En.spawnEnemyAt('grunt', 100, 100);
        Globals.roomFreezeUntil = Date.now() - 2000;
        Globals.enemies.forEach(e => { e.hp = 0; e.isDead = true; });
    });
    await expect.poll(() => page.evaluate(() => window.__bonus)).toContain('speedy');
});

test('no speedy bonus until the speedy timer (a HUD unlock) is unlocked', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const En = await import('/assets/js/modules/Enemies.js');
        window.__bonus = []; on(EVENTS.BONUS, ({ kind }) => window.__bonus.push(kind));
        const { Save, KEYS } = await import('/assets/js/modules/Storage.js');
        window.__G = Globals;
        Globals.gameData.showSpeedyTimer = false;
        Save.set(KEYS.UNLOCKED_IDS, []);
        Object.assign(Globals.roomData, { cleared: false, speedGoal: 5000, _clearMs: undefined, _speedy: undefined });
        Globals.enemies = [];
        En.spawnEnemyAt('grunt', 100, 100);
        Globals.roomFreezeUntil = Date.now() - 2000;
        Globals.enemies.forEach(e => { e.hp = 0; e.isDead = true; });
    });
    await expect.poll(() => page.evaluate(() => window.__G.roomData.cleared)).toBe(true);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({ bonus: window.__bonus, speedy: !!window.__G.roomData._speedy }));
    expect(r).toEqual({ bonus: expect.not.arrayContaining(['speedy']), speedy: false });
});
