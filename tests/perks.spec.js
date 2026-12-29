// Upgrade room perks: Starting Gun/Bomb, More Red/Green Shards, Second Chance, Shop Discount, Lucky, Magnet, Can't Be Confused, Torch
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

const setPerks = (page, perks) => page.evaluate(async (perks) => {
    const P = await import('/assets/js/modules/Persistence.js');
    P.saveUpgrades(Object.entries(perks).flatMap(([attr, n]) => Array.from({ length: n }, () => ({ type: 'perk', attr, value: 1 }))));
}, perks);

const startGuns = page => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    return Globals.groundItems.filter(i => i.startItem === 'gun').map(i => ({ type: i.data.type, rarity: i.data.rarity, special: !!i.data.special, starter: !!i.data.starter }));
});

test('the starting gun is a non-special gun of the allowed rarities, the same one for the same seed', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4); // Level 0 doesn't load the item list
    const r = await page.evaluate(async () => {
        const K = await import('/assets/js/modules/Perks.js');
        const t = window.allItemTemplates;
        const seeds = Array.from({ length: 300 }, (_, i) => i);
        const rarities = lvl => [...new Set(seeds.map(s => K.startGunFor(lvl, s, t)?.rarity))].sort();
        const names = [...new Set(seeds.map(s => K.startGunFor(3, s, t)?.name))];
        return {
            l1: rarities(1), l2: rarities(2), l3: rarities(3), none: K.startGunFor(0, 1, t),
            same: K.startGunFor(2, 1234, t).name === K.startGunFor(2, 1234, t).name,
            bad: names.filter(n => /peashooter|ghost|pacifier/i.test(n))
        };
    });
    expect(r).toEqual({ l1: ['common', 'uncommon'], l2: ['common', 'rare', 'uncommon'], l3: ['common', 'legendary', 'rare', 'uncommon'], none: null, same: true, bad: [] });
});

test('the starting gun drops once per run, in the first room', async ({ page }) => {
    await openGame(page);
    await setPerks(page, { startGun: 1 });
    const forget = () => page.evaluate(async () => (await import('/assets/js/modules/Persistence.js')).forgetRun());

    await forget();
    await playLevel(page, 4);
    await expect.poll(() => startGuns(page)).toHaveLength(1);
    const [gun] = await startGuns(page);
    expect(gun).toMatchObject({ type: 'gun', special: false, starter: false });

    // The next level of the same run: no second gun
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    expect(await startGuns(page)).toHaveLength(0);

    // A new run: another one
    await forget();
    await playLevel(page, 5);
    await expect.poll(() => startGuns(page)).toHaveLength(1);
});

test('no starting gun without the upgrade', async ({ page }) => {
    await openGame(page);
    await setPerks(page, {});
    await page.evaluate(async () => (await import('/assets/js/modules/Persistence.js')).forgetRun());
    await playLevel(page, 4);
    await page.waitForTimeout(500);
    expect(await startGuns(page)).toHaveLength(0);
});

test('the shard upgrades add 25% a level to every shard drop', async ({ page }) => {
    await openGame(page);
    await setPerks(page, { redShards: 2, greenShards: 1 });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pk = await import('/assets/js/modules/Pickups.js');
        Globals.gameState = -1;
        Object.assign(Globals.gameData, { redShards: true, greenShards: true });
        Globals.groundItems = [];
        Pk.spawnCurrencyShard(100, 100, 'red', 10);
        Pk.spawnCurrencyShard(100, 100, 'green', 10);
        Pk.spawnCurrencyShard(100, 100, 'green', 1);
        return Globals.groundItems.map(i => i.data.amount);
    });
    expect(r).toEqual([15, 13, 2]);
});

test('buying a perk in the upgrade room levels it up, up to its max', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await setPerks(page, {});
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const K = await import('/assets/js/modules/Perks.js');
        const room = await (await fetch('/json/rooms/special/upgrade/room.json')).json();
        Globals.gameState = -1; // step by hand
        Globals.enemies = []; Globals.groundItems = []; Globals.chests = [];
        S.spawnSwitches(room);
        const s = Globals.switches.find(x => x.name === 'Starting Gun');
        Object.assign(Globals.player, { x: s.x, y: s.y });
        Globals.player.inventory.maxRedShards = 1e9;
        const levels = [];
        for (let buy = 0; buy < 4; buy++) {
            Globals.player.inventory.redShards = S.upgradeCost(s); // (each level costs more)
            for (let i = 0; i < 10000 && Globals.player.inventory.redShards > 0; i++) {
                s.cooldown = 0; Globals.spaceHeld = false; S.updateSwitches(); Globals.spaceHeld = true; S.updateSwitches();
            }
            (await import('/assets/js/modules/Storage.js')).claimUpgrades(); // (picked up off the floor)
            levels.push(K.perkLevel('startGun'));
        }
        Globals.spaceHeld = false;
        return { levels, names: Globals.switches.filter(x => x.modify?.type === 'perk').map(x => x.name) };
    });
    expect(r.levels).toEqual([1, 2, 3, 3]);
    expect(r.names.sort()).toEqual(["Can't Be Confused", 'Lucky', 'Magnet', 'More Green Shards', 'More Red Shards', 'Second Chance', 'Secret Sense', 'Shop Discount', 'Starting Bomb', 'Starting Gun', 'Torch']);
});

test('upgrade switches stay clear of the portal in the middle of the room', async ({ page }) => {
    const room = await (await page.request.get('http://localhost:8080/json/rooms/special/upgrade/room.json')).json();
    const onPortal = Object.values(room.switches).filter(s => Math.abs(s.x - 400) < 110 && Math.abs(s.y - 300) < 130).map(s => s.name);
    expect(onPortal).toEqual([]);
});

test('the starting gun and bomb drop either side of the portal, once per run', async ({ page }) => {
    await openGame(page);
    await setPerks(page, { startGun: 1, startBomb: 2 });
    await page.evaluate(async () => (await import('/assets/js/modules/Persistence.js')).forgetRun());
    await playLevel(page, 4);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.groundItems.filter(i => i.startItem).length)).toBe(2);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Globals.groundItems.filter(i => i.startItem).map(i => ({ kind: i.startItem, type: i.data.type, clear: Math.hypot(i.x - Globals.canvas.width / 2, i.y - Globals.canvas.height / 2) > 120, starter: !!i.data.starter }));
    });
    expect(r.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
        { kind: 'bomb', type: 'bomb', clear: true, starter: false },
        { kind: 'gun', type: 'gun', clear: true, starter: false }]);
});

test('second chance brings you back once a level per run, then you die', async ({ page }) => {
    await openGame(page);
    await setPerks(page, { secondChance: 1 });
    await page.evaluate(async () => (await import('/assets/js/modules/Persistence.js')).forgetRun());
    await playLevel(page, 4);
    const state = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return { hp: Globals.player.hp, state: Globals.gameState };
    });
    const kill = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.enemies = []; Globals.player.hp = 0;
    });
    await kill();
    await expect.poll(async () => (await state()).hp).toBeGreaterThan(0);
    expect((await state()).state).toBe(1); // still playing
    await kill();
    await expect.poll(async () => (await state()).state).toBe(2); // game over
});

test('shop discount, lucky and magnet', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await setPerks(page, { shopDiscount: 2, lucky: 2, magnet: 1 });
    const r = await page.evaluate(async () => {
        const K = await import('/assets/js/modules/Perks.js');
        return {
            green: K.shardPrice(100, 'greenshards'), red: K.shardPrice(50, 'redshards'), key: K.shardPrice(2, 'key'),
            common: K.luckyChance('common', 0.5), rare: K.luckyChance('rare', 0.1), capped: K.luckyChance('uncommon', 0.9),
            magnet: K.magnetRange()
        };
    });
    expect(r).toEqual({ green: 80, red: 40, key: 2, common: 0.5, rare: 0.15000000000000002, capped: 1, magnet: 80 });

    // A shard just outside pickup range comes to you
    const got = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pk = await import('/assets/js/modules/Pickups.js');
        Globals.gameState = -1; Globals.enemies = [];
        Object.assign(Globals.gameData, { greenShards: true });
        Globals.groundItems = [];
        Pk.spawnCurrencyShard(Globals.player.x, Globals.player.y, 'green', 1);
        const s = Globals.groundItems[0];
        Object.assign(s, { x: Globals.player.x + 130, y: Globals.player.y, vx: 0, vy: 0, pickupCooldown: 0 });
        for (let i = 0; i < 120; i++) Pk.updateItems();
        return Globals.groundItems.includes(s);
    });
    expect(got).toBe(false);
});

test("can't be confused keeps the controls the right way round in a backwards room", async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const up = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/RoomModifiers.js');
        Globals.gameState = -1;
        Globals.roomData = { ...Globals.roomData, type: 'normal', _type: 'normal', modifier: 'backwards', isBoss: false, isSecret: false, cleared: false }; // (a beaten room is the right way round again)
        Globals.keys = { KeyW: true };
        const r = { up: R.moveKey('KeyW'), down: R.moveKey('KeyS') };
        Globals.keys = {};
        return r;
    });
    await setPerks(page, {});
    expect(await up()).toEqual({ up: false, down: true }); // reversed
    await setPerks(page, { unconfused: 1 });
    expect(await up()).toEqual({ up: true, down: false });
});

test('Torch: a dark room is barely lit without it, and lit well with it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const lit = async () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        Globals.roomData = { ...Globals.roomData, modifier: 'dark', type: 'normal', _type: 'normal', cleared: false, isBoss: false, isSecret: false };
        Globals.enemies = [{ type: 'grunt', x: 50, y: 50, hp: 5, size: 10 }];
        Globals.bullets = [];
        for (let i = 0; i < 60; i++) M.updateModifier();
        const { ctx, canvas, player } = Globals;
        Object.assign(player, { x: canvas.width / 2, y: canvas.height / 2 });
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        M.drawDark();
        // How far out along a line from the player it is still bright
        const d = ctx.getImageData(player.x, player.y, canvas.width / 2 - 1, 1).data;
        let r = 0; while (r < d.length / 4 && d[r * 4] > 128) r++;
        return r;
    });
    const P = perks => setPerks(page, perks);
    await P({});
    const dim = await lit();
    await P({ torch: 1 });
    const torch = await lit();
    expect(dim).toBeGreaterThan(20);
    expect(torch).toBeGreaterThan(dim * 1.6);
});


test('no upgrade switch sits in front of a door', () => {
    const room = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'json/rooms/special/upgrade/room.json'), 'utf8'));
    // The way in at each door: as wide as the door (50 either side of its middle), 80 deep
    const w = room.width, h = room.height, lanes = [[w / 2 - 50, 0, w / 2 + 50, 80], [w / 2 - 50, h - 80, w / 2 + 50, h], [0, h / 2 - 50, 80, h / 2 + 50], [w - 80, h / 2 - 50, w, h / 2 + 50]];
    const blocking = Object.values(room.switches).filter(s => { const r = (s.size || 40) / 2; return lanes.some(([l, t, rt, b]) => s.x + r > l && s.x - r < rt && s.y + r > t && s.y - r < b); }).map(s => s.name);
    expect(blocking).toEqual([]);
});
