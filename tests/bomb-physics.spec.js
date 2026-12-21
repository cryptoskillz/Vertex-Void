// Kicked bombs slow down and stay in the room (the ghost bomb used to speed up every frame and zoom about)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('a kicked bomb slows down, even with friction above 1, and stays inside the room', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const B = await import('/assets/js/modules/Bombs.js');
        const ghost = await (await fetch('/json/rewards/items/bombs/ghost.json')).json();
        const { width: w, height: h } = Globals.canvas;
        const run = physics => {
            const b = { x: w / 2, y: h / 2, vx: 45, vy: 20, baseR: 15, physics, canInteract: {}, exploding: false };
            Globals.bombs = [b];
            const saved = Globals.enemies; Globals.enemies = [];
            let maxSpeed = 0, outside = false;
            for (let i = 0; i < 600; i++) {
                B.updateBombsPhysics();
                maxSpeed = Math.max(maxSpeed, Math.hypot(b.vx, b.vy));
                if (b.x < 0 || b.x > w || b.y < 0 || b.y > h) outside = true;
            }
            Globals.enemies = saved; Globals.bombs = [];
            return { maxSpeed: Math.round(maxSpeed), outside, stopped: b.vx === 0 && b.vy === 0 };
        };
        return { ghost: run(ghost.physics), bad: run({ friction: 1.5, restitution: 0.5 }), ghostFriction: ghost.physics.friction };
    });
    expect(r.ghostFriction).toBeLessThan(1);
    for (const k of ['ghost', 'bad']) {
        expect(r[k].maxSpeed).toBeLessThanOrEqual(50);
        expect(r[k].outside).toBe(false);
        expect(r[k].stopped).toBe(true);
    }
});

test('a bomb hits enemies much harder than it hits you: a normal bomb takes 10 off a tank, 2 off you', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const B = await import('/assets/js/modules/Bombs.js');
        const normal = await (await fetch('/json/rewards/items/bombs/normal.json')).json();
        Globals.bomb = { ...normal, location: 'rewards/items/bombs/normal.json' };
        Globals.player.inventory.bombs = 3;
        Globals.player.lastBomb = 0;
        Globals.player.hp = Globals.player.maxHp = 10;
        Globals.player.invulnUntil = 0;
        Globals.bombs = [];
        Globals.bossIntroEndTime = 0; // (the room's intro freeze keeps enemies safe)
        const dropped = await B.dropBomb();
        const b = Globals.bombs[0];
        const tank = { type: 'tank', x: b.x + 40, y: b.y, hp: 25, maxHp: 25, size: 20 };
        Globals.enemies = [tank];
        b.explodeAt = Date.now() - 1;
        for (let i = 0; i < 10; i++) { B.drawBombs(Globals.roomData.doors); await new Promise(r => setTimeout(r, 16)); }
        return { dropped, tank: tank.hp, you: Globals.player.hp, enemyDamage: normal.explosion.enemyDamage };
    });
    expect(r.dropped).toBeTruthy();
    expect(r.enemyDamage).toBe(10);
    expect(r.tank).toBe(15);
    expect(r.you).toBe(8);
});

test('you can always walk out of a solid bomb you ended up inside, but not walk into one', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const wait = ms => new Promise(res => setTimeout(res, ms));
        Globals.enemies = [];
        Globals.roomFreezeUntil = 0;
        const W = Globals.canvas.width, H = Globals.canvas.height;
        const bomb = (x, y) => ({ x, y, vx: 0, vy: 0, baseR: 50, solid: true, moveable: false, exploding: false, explodeAt: Infinity, timer: Infinity, timerStart: Date.now(), physics: { friction: 0.9 }, canInteract: {}, doors: {} });
        // Half inside a big bomb (on your right): walk left, out of it
        Object.assign(Globals.player, { x: W / 2, y: H / 2 });
        Globals.bombs = [bomb(W / 2 + 30, H / 2)];
        Globals.keys = { KeyA: true };
        await wait(300);
        Globals.keys = {};
        const out = Globals.player.x < W / 2 - 5;
        // Next to it (on your left), walking right into it: stopped at its edge
        Object.assign(Globals.player, { x: W / 2 - 120, y: H / 2 });
        Globals.bombs = [bomb(W / 2, H / 2)];
        Globals.keys = { KeyD: true };
        await wait(600);
        Globals.keys = {};
        const gap = Math.round(W / 2 - Globals.player.x - Globals.player.size - 50);
        Globals.bombs = [];
        return { out, blocked: gap >= -1 };
    });
    expect(r).toEqual({ out: true, blocked: true });
});
