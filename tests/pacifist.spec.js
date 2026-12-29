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
    expect(r).toEqual({ notLast: null, killer: null, again: null, gun: 'pacifier', floor: ['pacifier', 'pacifier bomb'], unlocks: ['guns/player/pacifier', 'bombs/pacifier'] });
    await expect.poll(() => keeper(page)).toContain('wow. a nice gun.');

    // Pick it up and pull the trigger: bubbles, and he says so
    const fired = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const N = await import('/assets/js/modules/Narrator.js');
        const W = await import('/assets/js/modules/Weapons.js');
        N.hush();
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/pacifier.json')).json();
        Globals.bullets = [];
        Globals.player.lastClick = 0;
        W.fireBullet(0, 5, 5, 0, 0);
        return Globals.bullets.map(b => b.bubbles);
    });
    expect(fired).toEqual([true]);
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

test('the pacifier bomb: confetti and a heart over everyone, but it hurts and pushes no one; it still breaks crates, and the Keeper has a word, once', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const B = await import('/assets/js/modules/Bombs.js');
        const N = await import('/assets/js/modules/Narrator.js');
        N.hush();
        Globals.bomb = await (await fetch('/json/rewards/items/bombs/pacifier.json')).json();
        Globals.player.inventory.bombs = 5;
        Globals.roomData.obstacles = [{ type: 'crate', x: 300, y: 300, w: 40, h: 40 }];
        Globals.enemies = [{ type: 'grunt', hp: 5, maxHp: 5, x: 340, y: 330, size: 20, isDead: false, frozen: true }];
        Object.assign(Globals.player, { x: 360, y: 300, hp: 5, invulnUntil: 0, invuln: false });
        Globals.particles = [];
        Globals.bombs = [];
        await B.dropBomb();
        const b = Globals.bombs[0];
        Object.assign(b, { x: 320, y: 320, explodeAt: Date.now() });
        const at = { x: Globals.player.x, y: Globals.player.y };
        await new Promise(r => setTimeout(r, 120));
        const colours = new Set(Globals.particles.map(p => p.color)).size;
        await new Promise(r => setTimeout(r, 600));
        const crate = (Globals.roomData.obstacles || []).find(o => o.type === 'crate');
        return {
            confetti: b.confetti, heart: Globals.enemies[0]?.heartUntil > Date.now(), enemyHp: Globals.enemies[0]?.hp, hp: Globals.player.hp,
            moved: Math.hypot(Globals.player.x - at.x, Globals.player.y - at.y) > 2,
            crateGone: !crate || !!crate.broken || !!crate.destroyed || crate.hp <= 0,
            colours,
        };
    });
    expect(r).toMatchObject({ confetti: true, heart: true, enemyHp: 5, hp: 5, moved: false, crateGone: true });
    expect(r.colours).toBeGreaterThan(4);
    await expect.poll(() => keeper(page)).toMatch(/THWACK! (a party|confetti)/);
});

test('holding the pacifier, you have a barrel like any gun: pastel pink, with a flower in it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const look = () => {
            const c = Globals.ctx;
            c.setTransform(1, 0, 0, 1, 0, 0);
            c.clearRect(0, 0, Globals.canvas.width, Globals.canvas.height);
            Object.assign(Globals.player, { x: 300, y: 300, lastMoveX: 1, lastMoveY: 0 });
            Globals.keys = {};
            E.drawPlayer();
            const [r, g, b, a] = c.getImageData(300 + Globals.player.size + 4, 300, 1, 1).data;
            return a > 0 ? `${r},${g},${b}` : null;
        };
        Globals.gameState = -1; // (draw by hand)
        Globals.gun = { Bullet: { NoBullets: true } };
        const none = look();
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/pacifier.json')).json();
        return { none, pacifier: look() };
    });
    expect(r.none).toBeNull();
    expect(r.pacifier).toBe('255,192,217');
});

test('the pacifier blows bubbles: they pop on an enemy and hurt it not at all', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/pacifier.json')).json();
        Globals.bomb = {};
        Globals.player.inventory.bombs = 0;
        // (held still by a freeze: a made-up enemy has none of the fields it needs to walk)
        Globals.enemies = [{ type: 'grunt', hp: 5, maxHp: 5, x: 400, y: 300, size: 20, isDead: false, frozen: true, freezeEnd: Date.now() + 5000 }];
        Object.assign(Globals.player, { x: 330, y: 300 });
        Globals.bullets = [];
        W.fireBullet(0, 3, 3, 0, 0);
        const b = Globals.bullets[0];
        Object.assign(b, { x: 385, y: 300 });
        await new Promise(r => setTimeout(r, 200));
        return { bubble: b.bubbles, damage: b.damage, hp: Globals.enemies[0].hp, heart: Globals.enemies[0].heartUntil > Date.now(), gone: !Globals.bullets.includes(b), dead: Globals.enemies[0].isDead };
    });
    expect(r).toMatchObject({ bubble: true, damage: 0, hp: 5, gone: true, dead: false, heart: true });
});

test('a save from when the pacifier bomb was the confetti bomb gets the new name', async ({ page }) => {
    await page.addInitScript(() => {
        if (sessionStorage.getItem('vv_seeded')) return;
        sessionStorage.setItem('vv_seeded', '1');
        localStorage.setItem('game_unlocked_ids', JSON.stringify(['bombs/confetti', 'music']));
        localStorage.setItem('game_unlocks', JSON.stringify({ 'rewards/items/bombs/confetti.json': { unlocked: true } }));
    });
    await openGame(page);
    const r = await page.evaluate(() => ({ ids: JSON.parse(localStorage.getItem('game_unlocked_ids')), unlocks: Object.keys(JSON.parse(localStorage.getItem('game_unlocks'))) }));
    expect(r.ids).toContain('bombs/pacifier');
    expect(r.ids).not.toContain('bombs/confetti');
    expect(r.unlocks).toContain('rewards/items/bombs/pacifier.json');
});
