// The end of the boss rush: the ghost comes for you and mocks you until the switch comes up and you hit it, then runs from the portal (RushFinale.js)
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
        return G.bossKilled && !G.enemies.some(e => !e.isDead && !e.indestructible && e.type !== 'ghost') && F()?.stage === 'taunt';
    }, null, { timeout: 60000, polling: 200 });

    // She is the real ghost now: she chases you, she can be shot, she talks, and the portal stays shut
    await page.evaluate(() => { const g = G.enemies.find(e => e.type === 'ghost'); g.damage = 0; Object.assign(G.player, { x: 640, y: 360 }); Object.assign(g, { x: 1100, y: 360 }); });
    const before = await page.evaluate(() => ({ x: G.enemies.find(e => e.type === 'ghost').x, hp: G.enemies.find(e => e.type === 'ghost').hp }));
    await page.evaluate(() => { const g = G.enemies.find(e => e.type === 'ghost'); for (let i = 0; i < 3; i++) G.bullets.push({ x: g.x, y: g.y, vx: 0, vy: 0, size: 5, damage: 1, life: 60, ownerType: 'player' }); });
    await page.waitForTimeout(800);
    const first = await page.evaluate(() => {
        const g = G.enemies.find(e => e.type === 'ghost'), s = G.switches.find(s => s.action === 'lock');
        return { line: F().line, portal: G.portal.active, ghosts: G.enemies.filter(e => e.type === 'ghost' && e.finale).length, x: g.x, hp: g.hp, taunts: G.roomData.finale.taunts, sw: [s.hold, s.locked], armed: F().armed };
    });
    expect(first.taunts).toContain(first.line);
    expect(first.portal).toBe(false);
    expect(first.ghosts).toBe(1);
    expect(first.x).toBeLessThan(before.x); // coming for you
    expect(first.hp).toBeLessThan(before.hp); // shot
    expect(first.sw).toEqual(['down', true]);
    expect(first.armed).toBe(false);

    // Standing on the switch while it is down does nothing
    await page.evaluate(() => { const s = G.switches.find(s => s.action === 'lock'); Object.assign(G.player, { x: s.x, y: s.y }); });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => [F().stage, G.portal.active])).toEqual(['taunt', false]);

    // Her second cycle (hurried along): the room goes red, the switch comes up red, and the music is hers
    await page.evaluate(() => { const g = G.enemies.find(e => e.type === 'ghost'); g.spawnTime -= g.cycle; G.player.x = 640; G.player.y = 600; });
    await page.waitForFunction(() => F().armed && G.switches.find(s => s.action === 'lock').hold === 'armed' && G.ghostTrapActive, null, { timeout: 3000 });

    // Long after: her walls close in and push the switch in ahead of them, and she only ever says her own lines
    await page.evaluate(() => { const g = G.enemies.find(e => e.type === 'ghost'); g.spawnTime -= g.cycle * 3; G.roomShrinkSize = 150; });
    await page.waitForTimeout(500);
    const late = await page.evaluate(() => { const s = G.switches.find(s => s.action === 'lock'); return { inside: s.x - s.size / 2 > G.roomShrinkSize && s.y - s.size / 2 > G.roomShrinkSize, shrinking: G.roomShrinkSize > 150, speech: G.floatingTexts.filter(t => t.type === 'speech').length }; });
    expect(late).toEqual({ inside: true, shrinking: true, speech: 0 });

    // Stand on it: the portal opens and she runs... away from it
    await page.evaluate(() => { const s = G.switches.find(s => s.action === 'lock'); Object.assign(G.player, { x: s.x, y: s.y }); });
    await page.waitForFunction(() => F().stage === 'flee' && G.portal.active, null, { timeout: 3000 });
    expect(await page.evaluate(() => [F().line, G.enemies.some(e => e.type === 'ghost')])).toEqual([await page.evaluate(() => G.roomData.finale.flee), false]);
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
        G.enemies = []; G.bossKilled = true; G.portal.active = false; G.bullets = [];
        G.switches = [{ x: 60, y: 60, size: 30, action: 'lock', locked: true, state: 'active' }];
        G.player.x = 600; G.player.y = 400;
        const t = Date.now();
        F.updateFinale(t);
        const g = G.enemies.find(e => e.type === 'ghost' && e.finale);
        const s = G.switches[0];
        G.bullets.push({ x: s.x, y: s.y, size: 5, ownerType: 'player' });
        F.updateFinale(t + 100); // down: the shot does nothing
        const early = G.roomData._finale.stage;
        g.spawnTime -= g.cycle + 1;
        F.updateFinale(t + 200); // up it comes
        G.bullets.push({ x: s.x, y: s.y, size: 5, ownerType: 'player' });
        F.updateFinale(t + 300);
        const r = { early, ghost: !!g, stage: G.roomData._finale.stage, portal: G.portal.active, held: F.holdsPortal() };
        G.portal.active = false; G.bullets = []; G.enemies = []; G.ghostSpawned = false;
        return r;
    });
    expect(shot).toEqual({ early: 'taunt', ghost: true, stage: 'flee', portal: true, held: false });
    expect(errors).toEqual([]);
});
