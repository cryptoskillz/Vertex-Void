// Upgrade switches: standing on one selects it, Space pays. And the "No House Key!" door message.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

async function enterUpgradeRoom(page) {
    await openGame(page);
    await playLevel(page, 4);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const room = await (await fetch('/json/rooms/special/upgrade/room.json')).json();
        Globals.enemies = []; Globals.groundItems = []; Globals.chests = [];
        Globals.roomData = room;
        S.spawnSwitches(room);
        Object.assign(Globals.player.inventory, { redShards: 400, maxRedShards: 500 });
        Object.assign(Globals.player, { x: 300, y: 400 });
    });
}
const shards = page => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.player.inventory.redShards);
const stand = (page, x, y) => page.evaluate(async ([x, y]) => {
    Object.assign((await import('/assets/js/modules/Globals.js')).Globals.player, { x, y });
}, [x, y]);

test('an upgrade switch only takes shards when Space is pressed, and keeps taking while it is held', async ({ page }) => {
    await enterUpgradeRoom(page);

    // Standing on it costs nothing
    await stand(page, 50, 50);
    await page.waitForTimeout(700);
    expect(await shards(page)).toBe(400);

    // One tap, one payment
    await page.keyboard.press('Space', { delay: 60 });
    await page.waitForTimeout(600);
    expect(await shards(page)).toBe(350);

    // Holding keeps paying, until the shards run out
    await page.keyboard.down('Space');
    await expect.poll(() => shards(page)).toBeLessThanOrEqual(200);
    await page.keyboard.up('Space');
    const left = await shards(page);
    await page.waitForTimeout(500);
    expect(await shards(page)).toBe(left);

    // Walking onto a switch with Space already down costs nothing
    await stand(page, 300, 400);
    await page.keyboard.down('Space');
    await page.waitForTimeout(100);
    await stand(page, 200, 50);
    await page.waitForTimeout(500);
    await page.keyboard.up('Space');
    expect(await shards(page)).toBe(left);
});

test('the home door says No House Key, even while a ghost is talking', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const texts = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        Globals.enemies = [];
        Globals.roomStartTime = 0;
        Globals.roomData.doors = { top: { active: 1, locked: 2 } };
        Globals.player.inventory.houseKey = false;
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: 20, lastMoveX: 1, lastMoveY: 0 });
        const speech = () => [{ type: 'speech', text: 'Why does he keep up here?', life: 1 }];
        const said = () => Globals.floatingTexts.filter(t => t.type !== 'speech').map(t => t.text);

        // Walking into the door
        Globals.floatingTexts = speech();
        Globals.keys = { KeyW: true };
        R.updateRoomTransitions(Globals.roomData.doors, false);
        const walk = said();

        // Pressing Space at the door, facing another way
        const { STATES } = await import('/assets/js/modules/Constants.js');
        Globals.gameState = STATES.PLAY;
        Globals.floatingTexts = speech();
        Globals.keys = { Space: true };
        E.updateUse();
        return { walk, space: said() };
    });
    expect(texts).toEqual({ walk: ['No House Key!'], space: ['No House Key!'] });
});
