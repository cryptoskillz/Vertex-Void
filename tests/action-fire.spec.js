// The action key (Space / A) with nothing to use fires one shot the way you're facing, at the gun's own fire
// rate. Next to a door it's still the door's.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('the action key fires the way you face when nothing is in reach, but not at a door', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const wait = (ms) => new Promise(res => setTimeout(res, ms));
        const mine = () => Globals.bullets.filter(b => b.ownerType === 'player');
        const W = Globals.canvas.width, H = Globals.canvas.height;
        Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), NoBullets: false, fireRate: 0.3, speed: 6 };
        if (Globals.gun.Bullet.ammo) Globals.gun.Bullet.ammo.active = false;
        // In the middle of the room, facing right
        Object.assign(Globals.player, { x: W / 2 + 120, y: H / 2 + 120, lastMoveX: 1, lastMoveY: 0, lastShot: 0 });
        Globals.bullets = [];
        Globals.keys.Space = true;
        await wait(120);
        const shot = mine();
        const right = shot.length > 0 && shot.every(b => b.vx > 0 && Math.abs(b.vy) < 0.01);
        // Pressed again at once: the fire rate holds it back
        const n = shot.length;
        Globals.keys.Space = true;
        await wait(40);
        const held = mine().length === n;
        // Facing up, and at the top door: no shot (it's the door's press)
        Globals.bullets = [];
        Object.assign(Globals.player, { x: W / 2, y: 70, lastMoveX: 0, lastMoveY: -1, lastShot: 0 });
        await wait(80);
        Globals.keys.Space = true;
        await wait(120);
        const atDoor = mine().length;
        return { right, held, atDoor };
    });
    expect(r).toEqual({ right: true, held: true, atDoor: 0 });
});

test('the action key does not fire next to a chest, on a switch or over something on the floor', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), NoBullets: false, fireRate: 0.3, speed: 6 };
        if (Globals.gun.Bullet.ammo) Globals.gun.Bullet.ammo.active = false;
        const at = { x: 400, y: 400 };
        const tryIt = () => { Object.assign(Globals.player, at, { lastShot: 0, lastMoveX: 1, lastMoveY: 0 }); return W.fireFacing(); };
        const chests = Globals.chests, switches = Globals.switches, items = Globals.groundItems;
        Globals.chests = []; Globals.switches = []; Globals.groundItems = [];
        const open = tryIt();
        Globals.chests = [{ state: 'closed', x: 420, y: 380, width: 40, height: 40 }];
        const chest = tryIt(); Globals.chests = [];
        Globals.switches = [{ x: 400, y: 400, size: 30 }];
        const sw = tryIt(); Globals.switches = [];
        Globals.groundItems = [{ x: 410, y: 405, size: 15, data: { type: 'gun' } }];
        const item = tryIt();
        Globals.chests = chests; Globals.switches = switches; Globals.groundItems = items;
        return { open, chest, sw, item };
    });
    expect(r).toEqual({ open: true, chest: false, sw: false, item: false });
});

test('walking into a key-locked door at full speed stops you close enough to unlock it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const wait = (ms) => new Promise(res => setTimeout(res, ms));
        const H = Globals.canvas.height, W = Globals.canvas.width;
        const out = {};
        for (const [dir, key] of [['left', 'KeyA'], ['right', 'KeyD'], ['top', 'KeyW'], ['bottom', 'KeyS']]) {
            Globals.roomData.doors = { [dir]: { active: 1, locked: 1, hidden: 0 } };
            Globals.enemies = [];
            Globals.roomData.obstacles = [];
            Globals.player.speed = 10;
            Globals.player.inventory.keys = 1;
            // Start off the grid of 10s, so the last step would stop short
            Object.assign(Globals.player, { x: W / 2 + 3, y: H / 2 + 3 });
            if (dir === 'left' || dir === 'right') Globals.player.x = dir === 'left' ? 208 : W - 208;
            else Globals.player.y = dir === 'top' ? 208 : H - 208;
            Globals.keys[key] = true;
            await wait(600);
            Globals.keys[key] = false;
            Globals.keys.Space = true;
            await wait(100);
            out[dir] = Globals.roomData.doors[dir].locked === 0;
        }
        return out;
    });
    expect(r).toEqual({ left: true, right: true, top: true, bottom: true });
});

test('in a mirror room your mirror copy presses a switch it stands on', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        const wait = (ms) => new Promise(res => setTimeout(res, ms));
        const W = Globals.canvas.width, H = Globals.canvas.height;
        // A mirror room, not yet beaten (held that way for the test)
        Object.assign(Globals.roomData, { modifier: 'mirror', debugTwist: true });
        Object.defineProperty(Globals.roomData, 'cleared', { get: () => false, set() {}, configurable: true });
        Globals.roomFreezeUntil = 0;
        await wait(200);
        const sw = { x: 300, y: 250, size: 40, action: 'test', state: 'idle', cooldown: 0 };
        Globals.switches.push(sw);
        // You stand far from it; your mirror copy (the other side of the middle) stands on it
        Object.assign(Globals.player, { x: W - 300, y: H - 250 });
        await wait(200);
        const out = { mirroring: M.isMirroring(), pressed: sw.state === 'active' };
        delete Globals.roomData.cleared;
        return out;
    });
    expect(r).toEqual({ mirroring: true, pressed: true });
});

test('a copycat room: your mirror copy fires your gun when you do, the other way round', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    await page.waitForTimeout(500);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        const wait = (ms) => new Promise(res => setTimeout(res, ms));
        const w = Globals.canvas.width, h = Globals.canvas.height;
        Object.assign(Globals.roomData, { modifier: 'copycat', debugTwist: true });
        Object.defineProperty(Globals.roomData, 'cleared', { get: () => false, set() {}, configurable: true });
        Globals.roomFreezeUntil = 0;
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/peashooter.json')).json();
        await wait(200);
        Object.assign(Globals.player, { x: 300, y: 250 });
        Globals.bullets = [];
        W.fireBullet(0, 6, 6, 0, 0);
        const mine = Globals.bullets.filter(b => b.ownerType === 'player');
        const own = mine.find(b => !b.copied), copy = mine.find(b => b.copied);
        delete Globals.roomData.cleared;
        return { n: mine.length, flipped: !!copy && Math.abs(copy.x - (w - own.x)) < 1 && Math.abs(copy.y - (h - own.y)) < 1 && copy.vx === -own.vx };
    });
    expect(r).toEqual({ n: 2, flipped: true });
});
