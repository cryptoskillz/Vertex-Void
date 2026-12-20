// A pacifist run: nothing killed with a gun or bomb from the start of the run. Out of the last boss's room by the
// lock switch, the Keeper puts down the pacifier (a gun that does nothing) and it is unlocked for good.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// What the Keeper is saying or about to say
const keeper = page => page.evaluate(async () => {
    const { nowSaying } = await import('/assets/js/modules/Narrator.js');
    const { current, queue } = nowSaying();
    return [current, ...queue].filter(Boolean).map(l => l.keeper || l.you || '').join(' | ');
});

test('a gun or bomb kill ends a pacifist run; an enemy that runs into you and dies, or is shot by its own side, does not; a new run starts clean', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const UI = await import('/assets/js/modules/UI.js');
        const P = await import('/assets/js/modules/Persistence.js');
        const killed = () => localStorage.getItem('vv_run_killed') === 'true';
        P.forgetRun();
        const start = killed();
        UI.updateGameStats('kill', { type: 'grunt', lastHitBy: 'contact' });
        UI.updateGameStats('kill', { type: 'grunt', lastHitBy: 'enemy' });
        const harmless = killed();
        UI.updateGameStats('kill', { type: 'grunt', lastHitBy: 'weapon' });
        const shot = killed();
        P.forgetRun();
        const fresh = killed();
        UI.updateGameStats('bossKill', { type: 'boss' });
        return { start, harmless, shot, fresh, boss: killed() };
    });
    expect(r).toEqual({ start: false, harmless: false, shot: true, fresh: false, boss: true });
});

test('escaping the last boss on a pacifist run puts the pacifier on the floor, unlocks it, and the Keeper is impressed; firing it gets a THWACK, once', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const P = await import('/assets/js/modules/Persistence.js');
        const last = await (await fetch('/json/rooms/bosses/boss10/room.json')).json();
        const other = await (await fetch('/json/rooms/bosses/boss9/room.json')).json();
        Globals.groundItems = []; Globals.foundUnlocks = [];
        (await import('/assets/js/modules/Narrator.js')).hush();
        P.forgetRun();
        const notLast = await R.pacifistGun(other);
        localStorage.setItem('vv_run_killed', 'true');
        const killer = await R.pacifistGun({ ...last });
        localStorage.removeItem('vv_run_killed');
        const item = await R.pacifistGun(last);
        const again = await R.pacifistGun(last);
        return {
            notLast, killer, again, gun: item?.data?.name, floor: Globals.groundItems.map(i => i.data?.name),
            unlocks: Globals.foundUnlocks,
        };
    });
    expect(r).toEqual({ notLast: null, killer: null, again: null, gun: 'pacifier', floor: ['pacifier'], unlocks: ['guns/player/pacifier'] });
    await expect.poll(() => keeper(page)).toContain('wow. a nice gun.');

    // Pick it up and pull the trigger: nothing comes out, and he says so
    const fired = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const N = await import('/assets/js/modules/Narrator.js');
        const W = await import('/assets/js/modules/Weapons.js');
        N.hush();
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/pacifier.json')).json();
        Globals.bullets = [];
        Globals.player.lastClick = 0;
        W.fireBullet(0, 5, 5, 0, 0);
        return Globals.bullets.length;
    });
    expect(fired).toBe(0);
    await expect.poll(() => keeper(page)).toMatch(/THWACK! (it does nothing|what did you expect|a gun as useful)/);
    const second = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const N = await import('/assets/js/modules/Narrator.js');
        const W = await import('/assets/js/modules/Weapons.js');
        N.hush();
        Globals.player.lastClick = 0;
        W.fireBullet(0, 5, 5, 0, 0);
        await new Promise(r => setTimeout(r, 400));
        const { current, queue } = N.nowSaying();
        return [current, ...queue].filter(Boolean).map(l => l.keeper || '').join(' | ');
    });
    expect(second).not.toContain('THWACK');
});

test('in the maze, a room you escaped stays escaped: come back after it has filled up and the enemies run off at once, keeping their loot', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const P = await import('/assets/js/modules/Persistence.js');
        P.forgetRun();
        const entry = Object.values(Globals.levelMap).find(e => S.roomLocksDoors(e.roomData) && !e.roomData.isBoss && e.roomData.enemies?.length);
        // Escaped once, then the maze filled it again (Maze.js refillRooms)
        Object.assign(entry.roomData, { _escaped: true, _escape: { stage: 'done', runners: [] }, cleared: false, refilled: true });
        Globals.roomData = entry.roomData;
        Globals.canvas.width = entry.roomData.width || 800; Globals.canvas.height = entry.roomData.height || 600;
        Globals.groundItems = [];
        Globals.killsInRoom = 0;
        Globals.roomFreezeUntil = Date.now() - 5000;
        const kills = Globals.killEnemyCount;
        Globals.enemies = [{ type: 'grunt', hp: 5, maxHp: 5, x: 200, y: 200, size: 20, speed: 2, isDead: false }];
        await new Promise(r => setTimeout(r, 600));
        return {
            left: Globals.enemies.length,
            kills: Globals.killEnemyCount - kills, killsInRoom: Globals.killsInRoom,
            shards: Globals.groundItems.filter(i => i.data?.type === 'shard').length,
            runKilled: localStorage.getItem('vv_run_killed'),
        };
    });
    expect(r).toEqual({ left: 0, kills: 0, killsInRoom: 0, shards: 0, runKilled: null });
});
