const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

test('a gauntlet keeps spawning up to its cap, stops when destroyed, and the room then clears', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(2300); // room freeze
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const until = async (fn, ms = 5000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await wait(20); return fn(); };
        const p = Globals.player;
        p.invuln = true; // only the spawning is under test
        p.x = 700; p.y = 500;
        Globals.bullets = []; Globals.enemies = []; Globals.groundItems = [];
        Globals.roomData.obstacles = [{ type: 'wall', x: 345, y: 260, w: 40, h: 80 }];
        Globals.roomData.enemies = [{ type: 'gauntlet', count: 1 }];
        Globals.roomData.cleared = false;
        const [pad] = E.spawnGroup({ type: 'gauntlet', x: 300, y: 300, modifiers: { spawner: { spawnInterval: 150, maxMinions: 3, spawns: ['grunt'] } } }, 0);
        E.finishSpawn([pad]);
        const at = [pad.x, pad.y];

        const reachedCap = await until(() => E.liveMinions(pad).length === 3);
        await wait(600);
        const atCap = E.liveMinions(pad).length;
        const stuck = E.liveMinions(pad).filter(m => O.isBlocked(m.x, m.y, m.size * 0.9, 'enemy')).length;
        const locked = R.isRoomLocked();

        // Killing one lets another come, and it drops nothing
        const first = E.liveMinions(pad)[0];
        const drops = Globals.groundItems.length;
        first.hp = 0;
        await until(() => first.isDead);
        const dropped = Globals.groundItems.length - drops;
        const refilled = await until(() => E.liveMinions(pad).length === 3);

        // Shove the pad, or put a wall against it: it stays put
        Globals.roomData.obstacles[0].x = 325;
        pad.x += 50;
        await wait(60);
        const moved = [pad.x - at[0], pad.y - at[1]];

        // Destroy it: no more come, but the room stays locked until the minions are dead
        pad.hp = 0;
        await until(() => pad.isDead);
        const left = E.liveMinions(pad).length;
        await wait(600);
        const later = E.liveMinions(pad).length;
        const lockedAfterPad = R.isRoomLocked(), clearedEarly = !!Globals.roomData.cleared;
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.enemies.forEach(e => { e.hp = 0; });
        const cleared = await until(() => Globals.roomData.cleared);
        return { reachedCap, atCap, stuck, locked, dropped, refilled, moved, grew: later > left, lockedAfterPad, clearedEarly, cleared, unlocked: !R.isRoomLocked() };
    });
    expect(r).toEqual({
        reachedCap: true, atCap: 3, stuck: 0, locked: true, dropped: 0, refilled: true, moved: [0, 0],
        grew: false, lockedAfterPad: true, clearedEarly: false, cleared: true, unlocked: true
    });
    expect(errors).toEqual([]);
});

test('the gauntlet room is in the Level 5 and 6 pools and spawns its pad', async ({ page }) => {
    await openGame(page);
    for (const level of [5, 6]) {
        await playLevel(page, level);
        const r = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Enemies.js');
            const key = Object.keys(Globals.roomTemplates).find(k => /12_gauntlet/.test(k));
            const entry = key && Globals.roomTemplates[key].enemies.find(e => e.type === 'gauntlet');
            const [pad] = entry ? E.spawnGroup(JSON.parse(JSON.stringify(entry)), 0) : [];
            return { found: !!key, pad: !!pad?.spawner, max: pad?.spawner.maxMinions };
        });
        expect(r).toEqual({ found: true, pad: true, max: 6 });
    }
});

test('a gauntlet is a portal, so it has no eyes', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js'), E = await import('/assets/js/modules/Enemies.js');
        const ctx = Globals.ctx, fill = ctx.fillText, eyes = {};
        for (const type of ['gauntlet', 'grunt']) {
            Globals.enemies = [];
            E.finishSpawn(E.spawnGroup({ type, count: 1, x: 200, y: 200 }, 0));
            const drawn = [];
            ctx.fillText = function (t, ...a) { drawn.push(t); return fill.call(this, t, ...a); };
            E.drawEnemies();
            ctx.fillText = fill;
            eyes[type] = [Globals.enemies.length, drawn.some(t => /^\S \S$/.test(t))];
        }
        return eyes;
    });
    expect(r).toEqual({ gauntlet: [1, false], grunt: [1, true] });
});
