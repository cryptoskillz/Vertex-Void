// "Max Green Shards +100" really lets you carry 100 more, whichever player you are, and the
// upgrade room's permanent version is there on the next run
const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp } = require('./helpers');

const inv = (page) => page.evaluate(async () => {
    const i = (await import('/assets/js/modules/Globals.js')).Globals.player.inventory;
    return { green: i.greenShards, max: i.maxGreenShards };
});
const shards = (page, amount) => page.evaluate(async (amount) => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const E = await import('/assets/js/modules/Entities.js');
    const item = { x: Globals.player.x, y: Globals.player.y, data: { type: 'shard', shardType: 'green', amount } };
    Globals.groundItems.push(item);
    await E.pickupItem(item, Globals.groundItems.length - 1);
}, amount);

for (const player of ['circle', 'square', 'triangle']) test(`+100 max green shards lets the ${player} carry 200`, async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    // This player's own starting inventory
    await page.evaluate(async (player) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const data = await (await fetch(`/json/players/${player}.json`)).json();
        Globals.player.inventory = { ...data.inventory, greenShards: 0 };
    }, player);
    await shards(page, 150);
    expect(await inv(page)).toEqual({ green: 100, max: 100 });
    await pickUp(page, 'rewards/items/inventory/addmaxgreenshards.json');
    await shards(page, 150);
    expect(await inv(page)).toEqual({ green: 200, max: 200 });
    expect(errors).toEqual([]);
});

test('the upgrade room\'s permanent +100 max green shards is there on the next run', async ({ page }) => {
    const errors = await openGame(page);
    await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Persistence.js');
        P.saveUpgrades([...P.getUpgrades(), { type: 'player', attr: 'inventory.maxGreenShards', value: 100 }]);
    });
    await playLevel(page, 5);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).newRun());
    await expect.poll(async () => (await inv(page)).max, { timeout: 10000 }).toBe(200);
    await shards(page, 250);
    expect((await inv(page)).green).toBe(200);
    expect(errors).toEqual([]);
});
