// Mini bosses: one room on Levels 8 and 10, picked by the seed (level JSON "miniBoss")
const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

const POOL = { 8: ['apprentice', 'hopper'], 10: ['double', 'mrbrood', 'prickles'] };

for (const level of [5, 8, 10]) test(`Level ${level}: ${POOL[level] ? 'one mini boss room, both bosses turn up, and the same seed gives the same one' : 'no mini boss'}`, async ({ page }) => {
    await openGame(page);
    await loadLevel(page, level);
    const r = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        const find = () => Object.entries(G.levelMap).filter(([, e]) => e.roomData._type === 'miniboss').map(([c, e]) => [c, e.roomData.enemies[0].type, e.roomData.name]);
        const counts = new Set(), types = new Set(), spots = new Set(), bad = [];
        for (let i = 0; i < 100; i++) {
            generateLevel(G.gameData.NoRooms);
            const m = find();
            counts.add(m.length);
            m.forEach(([c, t]) => { types.add(t); spots.add(c); if (c === '0,0' || c === G.bossCoord || G.secretRooms[c]) bad.push(c); });
        }
        const random = G.random, runs = [];
        for (let i = 0; i < 2; i++) { let s = 12345; G.random = () => (s = (s * 16807) % 2147483647) / 2147483647; generateLevel(G.gameData.NoRooms); runs.push(JSON.stringify(find())); }
        G.random = random;
        return { counts: [...counts], types: [...types].sort(), spots: spots.size, bad, same: runs[0] === runs[1] };
    });
    if (!POOL[level]) { expect(r.counts).toEqual([0]); return; }
    expect(r.counts).toEqual([1]);
    expect(r.types).toEqual(POOL[level]);
    expect(r.spots).toBeGreaterThan(5);
    expect(r.bad).toEqual([]);
    expect(r.same).toBe(true);
});

for (const [level, id] of [[8, 'apprentice'], [8, 'hopper'], [10, 'double'], [10, 'prickles'], [10, 'mrbrood']]) test(`${id}: locks you in, attacks, and beating it pays out without the curse or a portal`, async ({ page }) => {
    test.setTimeout(60000);
    const errors = await openGame(page);
    await playLevel(page, level);
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isGameStarting; });
    await page.evaluate(async id => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        window.G = G; window.R = R;
        G.player.invuln = true;
        const [coord, entry] = Object.entries(G.levelMap).find(([, e]) => e.roomData._type === 'miniboss');
        entry.roomData.enemies[0].type = id;
        const [x, y] = coord.split(',').map(Number);
        R.changeRoom(x - G.player.roomX, y - G.player.roomY);
        Object.assign(G.player, { x: 200, y: 480 });
        G.player.hp = G.player.maxHp = 1000;
        window.mini = () => G.enemies.filter(e => e.type === 'miniboss' && !e.isDead);
        window.seen = new Set();
        setInterval(() => mini().forEach(m => m.act?.move && seen.add(m.act.move.type)), 30);
        window.kills = G.killEnemyCount;
    }, id);
    await page.waitForFunction(() => mini().length === 1 && !mini()[0].frozen && Date.now() > (G.roomFreezeUntil || 0));
    expect(await page.evaluate(() => R.isRoomLocked())).toBe(true);
    const move = { apprentice: 'bigGun', hopper: 'leap', double: 'charge', prickles: 'ring', mrbrood: 'charge' }[id];
    await page.waitForFunction(m => seen.has(m), move, { timeout: 8000 });
    expect(await page.evaluate(() => G.enemies.filter(e => e.partOf && !e.isDead).length)).toBe({ apprentice: 1, prickles: 5 }[id] || 0);
    if (id === 'double') {
        await page.evaluate(() => { mini()[0].hp = 10; });
        await page.waitForFunction(() => mini().length === 2 && mini().every(m => !m.frozen));
        await page.evaluate(() => { mini()[0].hp = 0; });
        await page.waitForFunction(() => mini().length === 1);
        expect(await page.evaluate(() => G.killEnemyCount - kills)).toBe(0); // half of it isn't a kill
    }
    await page.evaluate(() => { mini()[0].hp = 0; });
    await page.waitForFunction(() => !R.isRoomLocked() && G.roomData.cleared, null, { timeout: 5000 });
    const end = await page.evaluate(id => ({ kills: G.killEnemyCount - kills, cursed: G.bossKilled, portal: G.portal.active, trophy: Object.keys(G.killStatsTotal.combos).some(k => k.startsWith(id + '_')) }), id);
    expect(end).toEqual({ kills: 1, cursed: false, portal: false, trophy: true });
    await expect.poll(() => page.evaluate(() => G.groundItems.length)).toBeGreaterThan(0);

    expect(errors).toEqual([]);
});
