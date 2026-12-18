// The shield: drawn round the player, and its strength in the HUD
const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp } = require('./helpers');

const line = (page) => page.locator('[data-piece="shield"]');

// The brightest blue-ish pixel on a ring round the player (the shield is light blue)
const ring = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const p = Globals.player, r = p.size + 9;
    let best = 0;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const [cr, cg, cb] = Globals.ctx.getImageData(Math.round(p.x + Math.cos(a) * r), Math.round(p.y + Math.sin(a) * r), 1, 1).data;
        best = Math.max(best, Math.min(cg, cb) - cr); // blue and green well above red
    }
    return best;
});

test('a shield shows round the player and in the HUD, counts down when hit, and says when it is broken', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Object.assign(Globals.player, { x: 600, y: 450 }); // away from the room's title
        Globals.player.shield.active = false;
        Globals.gameData.showStatsPanel = true; // the HUD card (unlocked early in a real run)
    });
    await page.waitForTimeout(300);
    await expect(line(page)).toHaveClass(/hud-off/);
    expect(await ring(page)).toBeLessThan(40);

    await pickUp(page, 'rewards/items/modifiers/player/shield.json');
    await expect(line(page)).not.toHaveClass(/hud-off/);
    await expect(page.locator('#shield')).toHaveText('10 / 10');
    await expect.poll(() => ring(page)).toBeGreaterThan(60);

    const hit = (n) => page.evaluate(async (n) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        Globals.player.invulnUntil = 0;
        Globals.roomFreezeUntil = 0;
        E.takeDamage(n);
    }, n);
    await hit(3);
    await expect(page.locator('#shield')).toHaveText('7 / 10');
    await hit(20);
    await expect(page.locator('#shield')).toHaveText('BROKEN');
    await expect.poll(() => ring(page)).toBeLessThan(40);
    expect(errors).toEqual([]);
});

test('a new shield works after the last one broke, and a full one is left on the floor', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const item = await (await fetch('/json/rewards/items/modifiers/player/shield.json')).json();
        const pick = async () => { const i = { x: Globals.player.x, y: Globals.player.y, data: { ...item } }; Globals.groundItems.push(i); await E.pickupItem(i, 0); return !Globals.groundItems.includes(i); };
        const sh = () => Globals.player.shield;
        sh().active = false;
        const first = await pick();
        Globals.player.invulnUntil = 0; Globals.roomFreezeUntil = 0;
        E.takeDamage(50);
        const broken = sh().hp;
        const second = await pick();
        const full = await pick();
        return { first, broken, second, hp: sh().hp, full };
    });
    expect(r).toEqual({ first: true, broken: 0, second: true, hp: 10, full: false });
});
