const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// How far a curving bullet gets from where it was fired, and how far it has bent
async function flight(page, curve, range) {
    return page.evaluate(async ({ curve, range }) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        Globals.gameData.pause = true; // the game loop leaves the bullets alone; we move them here
        Globals.gameData.bulletRangeScale = 1; // measure the curve itself, not the bigger-room range boost
        Globals.enemies = [];
        Globals.bullets = [];
        const x = 100, y = Globals.canvas.height / 2;
        W.spawnBullet(x, y, 5, 0, { Bullet: { curve, range, speed: 5 } });
        const b = Globals.bullets[0];
        let far = 0;
        while (Globals.bullets.includes(b)) {
            W.updateBulletsAndShards([]);
            far = Math.max(far, Math.hypot(b.x - x, b.y - y));
        }
        const end = Math.hypot(b.x - x, b.y - y);
        Globals.gameData.pause = false;
        return { far, end, bend: Math.abs(Math.atan2(b.vy, b.vx)) };
    }, { curve, range });
}

test('curve: bullets bend but never loop back, so more range reaches further', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const short = await flight(page, 0.1, 50), long = await flight(page, 0.1, 60), longer = await flight(page, 0.1, 120);
    const tight = await flight(page, 0.2, 60);
    expect(short.bend).toBeGreaterThan(0.5);               // it really curves
    expect(long.end).toBeGreaterThan(short.end);           // range boost goes further
    expect(longer.end).toBeGreaterThan(long.end + 100);
    expect(longer.bend).toBeLessThanOrEqual(Math.PI / 2 + 1e-6); // a quarter turn at most
    expect(longer.end).toBeGreaterThan(longer.far - 1);     // it ends at its furthest point: no looping back
    expect(tight.bend).toBeGreaterThan(long.bend);         // a second curve bends harder
});
