const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('bank: C swaps 10 green shards for 1 red, and refuses with fewer than 10', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { STATES } = await import('/assets/js/modules/Constants.js');
        Object.assign(Globals.player.inventory, { greenShards: 25, redShards: 3 });
        Globals.gameState = STATES.BANK;
        document.getElementById('bankModal').style.display = 'flex';
        const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c' }));
        press(); press(); press(); // the third has only 5 green left
        const inv = Globals.player.inventory;
        return { green: inv.greenShards, red: inv.redShards, msg: document.getElementById('bankMessage').innerText, shown: document.getElementById('bankRedVal').innerText, inv: document.getElementById('bankInvVal').innerText };
    });
    expect(r).toEqual({ green: 5, red: 5, msg: 'Need 10 green shards.', shown: '5', inv: '5' });
});
