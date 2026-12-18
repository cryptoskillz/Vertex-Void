const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp } = require('./helpers');

test('+100 max green shards adds to the default 100, even when the character leaves the cap out', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        delete Globals.player.inventory.maxGreenShards; // as square and triangle used to
    });
    await pickUp(page, 'rewards/items/inventory/addmaxgreenshards.json');
    const max = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.player.inventory.maxGreenShards);
    expect(max).toBe(200);
});

test('every character keeps its shard caps in its inventory', async ({ page }) => {
    await openGame(page);
    const caps = await page.evaluate(async () => Promise.all(['square', 'triangle', 'circle'].map(async c =>
        (await (await fetch(`/json/players/${c}.json`)).json()).inventory)));
    caps.forEach(inv => { expect(inv.maxGreenShards).toBe(100); expect(inv.maxRedShards).toBe(500); });
});
