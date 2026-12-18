// The newer room twists: dark, ice, wind and wrap
const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp } = require('./helpers');

// Turn the current room into a test room. Its one enemy stands still (and can't hurt) in a corner.
async function enterRoom(page, room) {
    await page.evaluate(async (room) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        Globals.canvas.width = 800; Globals.canvas.height = 600;
        Globals.roomData = { name: 'Test', hardness: 5, doors: {}, obstacles: [], width: 800, height: 600, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100, moveType: { type: 'static', x: 100, y: 100 } }], ...room };
        Object.assign(Globals.player, { x: 400, y: 300, roomX: 5, roomY: 5, vx: 0, vy: 0, invulnUntil: 0 });
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.roomStartTime = Date.now() + 1e6; // no ghost
        E.spawnEnemies();
        Globals.enemies.forEach(e => { e.speed = 0; e.damage = 0; });
    }, room);
}

const state = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const p = Globals.player, el = document.getElementById('perfect');
    return { x: p.x, y: p.y, banner: el.style.display === 'block' ? el.innerText.toUpperCase() : '' };
});

const clear = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    Globals.enemies = [];
    Globals.roomData.cleared = true;
});

// How bright the room is at a spot, 0 to 255
const bright = (page, x, y) => page.evaluate(async ([x, y]) => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const d = Globals.ctx.getImageData(x - 3, y - 3, 6, 6).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += Math.max(d[i], d[i + 1], d[i + 2]);
    return sum / (d.length / 4);
}, [x, y]);

test('a dark room is black but for a circle round you and your shots, and the lights come up when it is beaten', async ({ page }) => {
    const errors = await openGame(page);
    // (with the Torch upgrade: without it the circle is much smaller, see perks.spec.js)
    await page.evaluate(async () => (await import('/assets/js/modules/Persistence.js')).saveUpgrades([{ type: 'perk', attr: 'torch', value: 1 }]));
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    // Something to look at (the floor is too dark to tell): an enemy far off, and you
    const enemies = [{ type: 'grunt', count: 1, x: 680, y: 450, moveType: { type: 'static', x: 680, y: 450 } }];
    await enterRoom(page, { enemies });
    await page.waitForTimeout(200);
    const far = await bright(page, 685, 450), near = await bright(page, 400, 300);
    expect(far).toBeGreaterThan(30);
    await enterRoom(page, { modifier: 'dark', enemies });
    await expect.poll(async () => (await state(page)).banner).toBe('LIGHT YOUR TORCH');
    await expect.poll(() => bright(page, 685, 450), { timeout: 4000 }).toBeLessThan(far * 0.1);
    // Round you it is as light as ever
    expect(await bright(page, 400, 300)).toBeGreaterThan(near * 0.9);
    // A shot carries its own light
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.bullets.push({ x: 685, y: 488, vx: 0, vy: 0, size: 4, ownerType: 'player', passThroughPlayer: true, createdAt: Date.now(), colour: 'yellow' });
    });
    await expect.poll(() => bright(page, 685, 450)).toBeGreaterThan(far * 0.9);
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.bullets = []; });
    await expect.poll(() => bright(page, 685, 450)).toBeLessThan(far * 0.1);
    // Beaten (the enemy left standing, to look at): the lights come up
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.roomData.cleared = true; });
    await expect.poll(() => bright(page, 685, 450), { timeout: 6000 }).toBeGreaterThan(far * 0.9);
    expect(errors).toEqual([]);
});

test('an ice room: slow to get going, and you keep sliding when you let go, until a wall stops you', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    // Frames by hand, so the timing is exact
    const run = (keys, frames) => page.evaluate(async ([keys, frames]) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const { updateModifier } = await import('/assets/js/modules/ModifierEffects.js');
        keys.forEach(k => { Globals.keys[k] = true; });
        const xs = [];
        for (let i = 0; i < frames; i++) { E.updateMovementAndDoors({}, true); updateModifier(); xs.push(Globals.player.x); }
        keys.forEach(k => { Globals.keys[k] = false; });
        return xs;
    }, [keys, frames]);
    await enterRoom(page, {});
    await run([], 2);
    const speed = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.player.speed);
    const plain = await run(['KeyD'], 10);
    expect(plain[9] - plain[8]).toBeCloseTo(speed, 5); // full speed straight away
    const plainStop = await run([], 5);
    expect(plainStop[4]).toBe(plainStop[0]); // and stops dead

    await enterRoom(page, { modifier: 'ice' });
    await expect.poll(async () => (await state(page)).banner).toBe('ON THIN ICE');
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Object.assign(Globals.player, { x: 200, y: 300 }); });
    await run([], 2);
    const go = await run(['KeyD'], 30);
    expect(go[1] - go[0]).toBeLessThan(speed / 4); // slow to get going
    expect(go[29] - go[28]).toBeGreaterThan(speed * 0.6); // but gets up to speed
    const glide = await run([], 20);
    expect(glide[19] - glide[0]).toBeGreaterThan(speed * 8); // let go and you keep sliding
    // Into the wall: it stops you dead, and you don't bounce back
    const wall = await run(['KeyD'], 200);
    const right = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.canvas.width - 20);
    expect(Math.max(...wall)).toBeLessThanOrEqual(right);
    expect(wall[199]).toBeGreaterThan(right - 5);
    const after = await run([], 10);
    expect(after[9]).toBe(wall[199]);
    expect(errors).toEqual([]);
});

test('a wind room blows you, the enemies and the bullets one way, and you can still walk against it', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    // Blowing right; the enemy can walk
    await enterRoom(page, { modifier: 'wind', windAngle: 0, enemies: [{ type: 'grunt', count: 1, x: 200, y: 450 }] });
    await expect.poll(async () => (await state(page)).banner).toBe('HOLD ON TIGHT');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const { updateModifier } = await import('/assets/js/modules/ModifierEffects.js');
        const { updateBulletsAndShards } = await import('/assets/js/modules/Weapons.js');
        const p = Globals.player, en = Globals.enemies[0];
        // Let it get up to full strength
        for (let i = 0; i < 60; i++) updateModifier();
        en.speed = 0;
        Object.assign(p, { x: 400, y: 300 });
        const before = { p: p.x, e: en.x };
        for (let i = 0; i < 20; i++) { E.updateMovementAndDoors({}, true); updateModifier(); }
        const still = { p: p.x - before.p, py: p.y - 300, e: en.x - before.e, speed: p.speed };
        // Walking into it
        p.x = 400;
        Globals.keys.KeyA = true;
        for (let i = 0; i < 20; i++) { E.updateMovementAndDoors({}, true); updateModifier(); }
        Globals.keys.KeyA = false;
        const against = p.x - 400;
        // A bullet fired straight up drifts right
        Globals.bullets = [{ x: 400, y: 500, vx: 0, vy: -5, speed: 5, size: 4, ownerType: 'player', passThroughPlayer: true, createdAt: Date.now() }];
        for (let i = 0; i < 20; i++) updateBulletsAndShards([]);
        const shot = Globals.bullets[0] ? Globals.bullets[0].x - 400 : null;
        Globals.bullets = [];
        return { still, against, shot };
    });
    expect(r.still.p).toBeCloseTo(20 * 0.3 * r.still.speed, 0); // 30% of walking speed
    expect(r.still.py).toBe(0);
    expect(r.still.e).toBeCloseTo(24, 0); // 1.2 a frame
    expect(r.against).toBeCloseTo(-20 * 0.7 * r.still.speed, 0); // walking speed less the wind
    expect(r.shot).toBeCloseTo(30, 0); // 1.5 a frame
    // Beaten: it drops
    await clear(page);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/ModifierEffects.js')).windDrift()[0]), { timeout: 4000 }).toBe(0);
    expect(errors).toEqual([]);
});

test('a wrap room: walk into a wall and come out of the other one, and shots come round once', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'wrap', obstacles: [{ type: 'wall', x: 720, y: 400, w: 80, h: 80 }] });
    await expect.poll(async () => (await state(page)).banner).toBe('WHAT GOES AROUND');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const { updateModifier } = await import('/assets/js/modules/ModifierEffects.js');
        const { updateBulletsAndShards } = await import('/assets/js/modules/Weapons.js');
        const p = Globals.player;
        const walk = (key, frames) => {
            Globals.keys[key] = true;
            for (let i = 0; i < frames; i++) { E.updateMovementAndDoors({}, true); updateModifier(); }
            Globals.keys[key] = false;
            return [Math.round(p.x), Math.round(p.y)];
        };
        Object.assign(p, { x: 60, y: 200 });
        const left = walk('KeyA', 6);
        Object.assign(p, { x: 400, y: 40 });
        const up = walk('KeyW', 4);
        // Something in the way on the other side: you stay put
        Object.assign(p, { x: 60, y: 440 });
        const blocked = walk('KeyA', 6);
        // A shot out of the right wall comes back in on the left, then goes on its way out
        Globals.bullets = [{ x: 790, y: 100, vx: 8, vy: 0, speed: 8, size: 4, ownerType: 'player', passThroughPlayer: true, createdAt: Date.now() }];
        const xs = [];
        for (let i = 0; i < 4; i++) { updateBulletsAndShards([]); xs.push(Globals.bullets[0] ? Math.round(Globals.bullets[0].x) : null); }
        for (let i = 0; i < 200 && Globals.bullets.length; i++) updateBulletsAndShards([]);
        return { left, up, blocked, xs, gone: Globals.bullets.length === 0 };
    });
    expect(r.left[0]).toBeGreaterThan(700); // out of the left wall, in at the right
    expect(r.left[1]).toBe(200);
    expect(r.up[1]).toBeGreaterThan(500);
    expect(r.blocked[0]).toBe(20);
    expect(r.xs[0]).toBe(798);
    expect(r.xs[1]).toBeLessThan(20);
    expect(r.gone).toBe(true); // only the once
    expect(errors).toEqual([]);
});
