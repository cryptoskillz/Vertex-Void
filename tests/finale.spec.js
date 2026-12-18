// The end of the boss rush: the ghost mocks you until you hit the switch, then runs from the portal (RushFinale.js)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test.use({ viewport: { width: 1920, height: 1080 } });

test('after the last boss the ghost mocks you, the switch opens the portal, she runs and the Keeper wonders', async ({ page }) => {
    test.setTimeout(90000);
    const errors = await openGame(page);
    await playLevel(page, 9);
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isGameStarting; });
    await page.evaluate(async () => {
        const at = p => import(`/assets/js/modules/${p}.js`);
        const { Globals: G } = await at('Globals'), R = await at('Rooms');
        G.player.invuln = true;
        G.player.hp = G.player.maxHp = 1000;
        G.goldenPath.slice(1).forEach(to => { const [x, y] = to.split(',').map(Number); R.changeRoom(x - G.player.roomX, y - G.player.roomY); });
        Object.assign(G.player, { x: 200, y: 300 });
        window.G = G;
        window.F = () => G.roomData._finale;
    });
    // Every boss in the rush, one wave after another
    await page.waitForFunction(() => {
        G.player.x = 200; G.player.y = 300;
        G.enemies.filter(e => !e.isDead && e.type === 'boss').forEach(e => { e.hp = 0; });
        return G.bossKilled && !G.enemies.some(e => !e.isDead && !e.indestructible) && F()?.stage === 'taunt';
    }, null, { timeout: 60000, polling: 200 });

    // She talks, she isn't an enemy, and the portal stays shut while she does
    const first = await page.evaluate(() => ({ line: F().line, portal: G.portal.active, ghosts: G.enemies.filter(e => e.type === 'ghost').length, taunts: G.roomData.finale.taunts }));
    expect(first.taunts).toContain(first.line);
    expect(first.portal).toBe(false);
    expect(first.ghosts).toBe(0);
    await page.waitForFunction(() => F().i > 1, null, { timeout: 10000 });
    expect(await page.evaluate(() => G.portal.active)).toBe(false);

    // Stand on the switch: the portal opens and she runs for it... away from it
    await page.evaluate(() => { const s = F().switch; Object.assign(G.player, { x: s.x, y: s.y }); });
    await page.waitForFunction(() => F().stage === 'flee' && G.portal.active, null, { timeout: 3000 });
    expect(await page.evaluate(() => F().line)).toBe(await page.evaluate(() => G.roomData.finale.flee));
    await page.evaluate(() => { G.player.x = 200; G.player.y = 300; }); // (off the portal)
    await page.waitForFunction(() => F().stage === 'gone', null, { timeout: 6000 });
    await expect(page.locator('#narrator')).toContainText('she ran', { timeout: 8000 });
    expect(errors).toEqual([]);
});

test('the switch can be shot, and the finale lines read in the right voices', async ({ page }) => {
    const errors = await openGame(page);
    const room = await page.evaluate(async () => (await (await fetch('/json/rooms/bosses/boss9/room.json')).json()).finale);
    expect(room.taunts.length).toBeGreaterThanOrEqual(4);
    expect(room.keeper.at(-1)).toMatch(/^(THWACK|KWATZ)!/);
    expect(room.keeper.join(' ')).toMatch(/lions, and tigers, and bears/);
    [...room.taunts, ...room.keeper, room.flee].forEach(l => expect(l.replace(/^(THWACK|KWATZ)!/, '')).toBe(l.replace(/^(THWACK|KWATZ)!/, '').toLowerCase()));
    const shot = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const F = await import('/assets/js/modules/RushFinale.js');
        G.roomData = { isBoss: true, finale: { taunts: ['go on then.'], flee: 'not yet!', keeper: ['she ran.'] } };
        G.enemies = []; G.bossKilled = true; G.portal.active = false;
        G.player.x = 50; G.player.y = 50;
        const t = Date.now();
        F.updateFinale(t);
        F.updateFinale(t + 1300); // she has arrived
        const s = G.roomData._finale.switch;
        G.bullets.push({ x: s.x, y: s.y, size: 5, ownerType: 'player' });
        F.updateFinale(t + 2000);
        const r = { stage: G.roomData._finale.stage, portal: G.portal.active, held: F.holdsPortal() };
        G.portal.active = false; G.bullets = [];
        return r;
    });
    expect(shot).toEqual({ stage: 'flee', portal: true, held: false });
    expect(errors).toEqual([]);
});
