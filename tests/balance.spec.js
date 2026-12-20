// Balance fixes (Dec 2026): maze rooms lean towards hearts and forget old drops, shot freezes can't lock an
// enemy out of dying, the freeze chance is capped, and bomb blasts reach big enemies through a crowd.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('maze: a warp back clears what was left lying in beaten rooms, and hearts get likelier the more you are lost', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/Maze.js');
        const coord = Globals.goldenPath[1];
        const entry = Globals.levelMap[coord];
        entry.roomData.cleared = true;
        entry.savedItems = [{ x: 1, y: 1, data: { name: 'old' } }];
        Globals.visitedRooms[coord] = entry;
        M.refillRooms();
        Globals.wrongTurns = 0;
        const first = M.mazeHealthChance();
        Globals.wrongTurns = 3;
        const lost = M.mazeHealthChance();
        Globals.wrongTurns = 50;
        const most = M.mazeHealthChance();
        Globals.groundItems = [];
        const dropped = M.mazeHealthDrop(0, { enemies: [{ type: 'grunt', count: 1 }] });
        const noFight = M.mazeHealthDrop(0, { enemies: [] });
        const heart = Globals.groundItems.some(it => /addhp/.test(it.data?.location || ''));
        return { items: entry.savedItems, refilled: entry.roomData.refilled, first, lost: lost > first, most, dropped, noFight, heart };
    });
    expect(r).toEqual({ items: null, refilled: true, first: 0.25, lost: true, most: 0.7, dropped: true, noFight: false, heart: true });
});

test('a shot-frozen enemy can always be hurt, is not re-frozen straight away, and the freeze chance is capped', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const frame = () => new Promise(res => setTimeout(res, 100));
        Globals.roomFreezeUntil = Date.now() - 1;
        Globals.bossIntroEndTime = 0;
        Globals.gameData.freezeCap = 1; // (so this shot surely freezes)
        Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), freezeChance: 5, freezeDuration: 60000 };
        const en = { type: 'grunt', hp: 1000, maxHp: 1000, x: 400, y: 300, size: 20, speed: 0, damage: 0, solid: true, invulnerable: true, frozen: true, freezeEnd: Date.now() - 1 };
        Globals.enemies = [en];
        Globals.player.x = 1000; Globals.player.y = 600;
        await frame();
        const shoot = async () => { Globals.bullets.push({ x: en.x, y: en.y, vx: 0, vy: 0, size: 5, damage: 1, ownerType: 'player', life: 100 }); await frame(); };
        await shoot();
        const frozen = en.frozen && en.iced, hurtable = !en.invulnerable;
        const lasts = en.freezeEnd - Date.now() <= 1500;
        const hp1 = en.hp;
        await shoot();
        return { frozen, hurtable, lasts, hurt: en.hp < hp1, cap: E.FREEZE_CAP };
    });
    expect(r).toEqual({ frozen: true, hurtable: true, lasts: true, hurt: true, cap: 0.25 });
});

test('a bomb reaches the edge of a big enemy, and other enemies in the way no longer shield it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.roomFreezeUntil = Date.now() - 1;
        Globals.bossIntroEndTime = 0;
        const mk = (x, size) => ({ type: 'grunt', hp: 100, maxHp: 100, x, y: 300, size, speed: 0, damage: 0, solid: true, frozen: true, freezeEnd: Date.now() + 60000 });
        const big = mk(530, 60), front = mk(450, 15), back = mk(500, 15);
        Globals.enemies = [front, back, big];
        Globals.player.x = 1000; Globals.player.y = 600;
        Globals.bombs.push({ x: 400, y: 300, maxR: 100, baseR: 15, exploding: true, explosionStartAt: Date.now(), didDamage: false, damage: 2, enemyDamage: 10, canDamagePlayer: false, r: 15, timer: 0 });
        await new Promise(res => setTimeout(res, 300));
        return { big: big.hp, back: back.hp };
    });
    expect(r).toEqual({ big: 90, back: 90 });
});
