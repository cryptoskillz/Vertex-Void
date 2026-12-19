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
