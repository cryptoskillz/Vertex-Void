// Kicked bombs slow down and stay in the room (the ghost bomb used to speed up every frame and zoom about)
const { test, expect } = require('@playwright/test');
const { openGame } = require('./helpers');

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
