const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel, pickUp } = require('./helpers');

test('room rewards follow hardness, and bonuses pay more in harder rooms', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const Rw = await import('/assets/js/modules/Rewards.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const value = t => !t ? 0 : ['common', 'uncommon', 'rare', 'legendary'].reduce((s, k, i) => s + (t[k] ? (t[k].count ?? 1) * t[k].dropChance * [1, 2, 4, 8][i] : 0), 0);
        const ladder = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(h => value(Rw.roomClearDrops({ hardness: h })));
        const zeroItem = { common: { count: 1, dropChance: 0 }, uncommon: { count: 1, dropChance: 0 }, rare: { count: 1, dropChance: 0 }, legendary: { count: 1, dropChance: 0 } };
        const treasure = await (await fetch('/json/rooms/normal/08_treasure_swarm/room.json')).json();
        const perfect = Globals.gameData.rewards.perfect;
        return {
            ladder,
            start: Rw.roomClearDrops({ hardness: 0 }),
            editorDefault: value(Rw.roomClearDrops({ hardness: 3, item: zeroItem })),
            treasureLegendary: Rw.roomClearDrops(treasure).legendary.dropChance,
            easyRare: Rw.scaledBonus(perfect, { hardness: 1 }).rare.dropChance,
            hardRare: Rw.scaledBonus(perfect, { hardness: 8 }).rare.dropChance,
            keyCheap: Rw.keyBonusDrops(Globals.gameData.rewards.key, { hardness: 8, keyBonus: 0.1 }).uncommon.dropChance,
            keyFull: Rw.keyBonusDrops(Globals.gameData.rewards.key, { hardness: 8 }).uncommon.dropChance,
        };
    });
    for (let i = 1; i < r.ladder.length; i++) expect(r.ladder[i]).toBeGreaterThanOrEqual(r.ladder[i - 1]);
    expect(r.ladder[9]).toBeGreaterThan(r.ladder[0] * 4);
    expect(r.start).toBeNull();
    expect(r.editorDefault).toBeGreaterThan(0);
    expect(r.treasureLegendary).toBe(0.35);
    expect(r.hardRare).toBeGreaterThan(r.easyRare);
    expect(r.keyCheap).toBeLessThan(r.keyFull);
});

test('every normal room has a hardness, and harder rooms are worth more', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(async () => {
        const Rw = await import('/assets/js/modules/Rewards.js');
        const { rooms } = await (await fetch('/json/rooms/normal/manifest.json')).json();
        const out = [];
        for (const id of rooms) {
            const room = await (await fetch(`/json/rooms/${id}/room.json`)).json();
            out.push({ id, hardness: room.hardness, speedGoal: room.speedGoal, hasDrops: !!Rw.roomClearDrops(room) });
        }
        return out;
    });
    r.forEach(room => {
        expect(room.hardness, room.id).toBeGreaterThan(0);
        expect(room.hasDrops, room.id).toBe(true);
        // No impossible hand-set speed goals: either none (worked out from the enemies) or at least 3s
        if (room.speedGoal !== undefined) expect(room.speedGoal, room.id).toBeGreaterThanOrEqual(3000);
    });
});

test("the speedy goal is worked out from the room's enemies", async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const Rw = await import('/assets/js/modules/Rewards.js');
        const small = { hardness: 1 }, big = { hardness: 8 }, fixed = { speedGoal: 7000 };
        Rw.setAutoSpeedGoal(small, [{ maxHp: 1 }, { maxHp: 1 }]);
        Rw.setAutoSpeedGoal(big, [{ maxHp: 37 }, { maxHp: 25 }]);
        Rw.setAutoSpeedGoal(fixed, [{ maxHp: 100 }]);
        return [Rw.speedGoalFor(small), Rw.speedGoalFor(big), Rw.speedGoalFor(fixed)];
    });
    expect(r[0]).toBeGreaterThanOrEqual(3000);
    expect(r[1]).toBeGreaterThan(r[0] + 5000);
    expect(r[2]).toBe(7000);
});

test('bonuses: perfect pays most, every bonus grows with hardness, easy rooms pay little', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const Rw = await import('/assets/js/modules/Rewards.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const value = t => !t ? 0 : ['common', 'uncommon', 'rare', 'legendary'].reduce((s, k, i) => s + (t[k] ? (t[k].count ?? 1) * t[k].dropChance * [1, 2, 4, 8][i] : 0), 0);
        const out = {};
        for (const kind of ['speedy', 'shooter', 'noDamage', 'perfect']) {
            out[kind] = [1, 4, 8].map(h => value(Rw.bonusDrops(kind, { hardness: h })));
        }
        out.goals = [Globals.gameData.perfectGoal, Globals.gameData.noDamageGoal, Globals.gameData.shooterGoal];
        return out;
    });
    expect(r.goals).toEqual([5, 20, 15]);
    for (const kind of ['speedy', 'shooter', 'noDamage', 'perfect']) {
        expect(r[kind][1]).toBeGreaterThan(r[kind][0]);
        expect(r[kind][2]).toBeGreaterThan(r[kind][1]);
        expect(r[kind][0]).toBeLessThan(1.5); // easy rooms pay little
    }
    expect(r.perfect[2]).toBeGreaterThan(r.noDamage[2]);
    expect(r.noDamage[2]).toBeGreaterThan(r.shooter[2]);
    expect(r.shooter[2]).toBeGreaterThan(r.speedy[2]);
});

test('a streak bonus is sized by the average hardness of the rooms in the streak', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(async () => {
        const Rw = await import('/assets/js/modules/Rewards.js');
        // an old easy streak (1, 1) broke, then a new streak of 8, 8, 6
        const list = [1, 1, 8, 8, 6];
        return [Rw.streakHardness(list, 3), Rw.streakHardness(list, 5), Rw.streakHardness([], 0)];
    });
    expect(r[0]).toBeCloseTo(22 / 3);
    expect(r[1]).toBeCloseTo(24 / 5);
    expect(r[2]).toBe(0);
});

test('a key bonus that drops shows its banner, and the room behind the locked door still fills up', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const sides = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
        const [side, [dx, dy]] = Object.entries(sides).find(([, [x, y]]) => Globals.goldenPath[1] === `${x},${y}`); // always a normal room
        const next = Globals.levelMap[`${dx},${dy}`];
        Object.assign(next.roomData, { hardness: 5, keyBonus: 1, rush: undefined, enemyCount: undefined, enemies: [{ type: 'grunt', count: 2 }] });
        next.cleared = false;
        Globals.gameData.rewards.key = { common: { count: 1, dropChance: 1 } }; // always drops
        Globals.player.inventory.keys = 1;
        Globals.player.roomX = 0; Globals.player.roomY = 0;
        Globals.roomData.doors[side] = { ...(Globals.roomData.doors[side] || {}), active: 1, locked: 0, unlockedByKey: true };
        let error = null;
        try { R.changeRoom(dx, dy); } catch (e) { error = e.message; }
        return { error, bonus: !!next.bonusAwarded, banner: document.getElementById('perfect').innerText.toUpperCase(), enemies: Globals.enemies.filter(e => e.templateId === 'grunt').length };
    });
    expect(r).toEqual({ error: null, bonus: true, banner: 'KEY BONUS!', enemies: 2 });
});

test('every unlock a boss can drop does something as soon as it is picked up', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isGameStarting; });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const P = await import('/assets/js/modules/Pickups.js'), S = await import('/assets/js/modules/Persistence.js');
        const { fireBullet } = await import('/assets/js/modules/Weapons.js');
        const get = async p => (await fetch(`/json/rewards/${p}.json`)).json();
        const state = () => JSON.stringify([S.gunId(), Globals.gun, S.bombId(), Globals.player.inventory, Globals.player.maxHp, Globals.player.shield.active, Globals.player['3dglasses'], Globals.gameData]);
        const pick = async (id, details) => {
            const item = { x: 300, y: 300, data: { type: 'unlock', name: details.name, details, unlockId: id } };
            Globals.groundItems.push(item);
            await P.pickupItem(item, 'You');
        };
        const out = { nothing: [], left: 0 };
        for (const id of (await get('unlocks/manifest')).unlocks) {
            const details = await get(`unlocks/${id}`);
            if (details.spawnable === false) continue;
            S.applyLoadout({ gun: await S.fetchItemConfig('gun', 'peashooter'), bomb: await S.fetchItemConfig('bomb', 'normal') });
            Object.assign(Globals.player.inventory, { keys: 0, bombs: 0 });
            const before = state();
            await pick(id, details);
            if (state() === before) out.nothing.push(id);
            if (id === 'guns/player/2way') { Globals.bullets = []; fireBullet(2, 5, 5, 0, 0); out.twoWay = Globals.bullets.map(b => Math.sign(b.vx)); }
        }
        // No room for the keys: they wait on the floor
        Globals.groundItems = [];
        Globals.player.inventory.keys = Globals.player.inventory.maxKeys;
        await pick('inventory/add3keys', await get('unlocks/inventory/add3keys'));
        out.left = Globals.groundItems.length;
        return out;
    });
    // The upgrade room is there from the next level on
    expect(r).toEqual({ nothing: ['game/rooms/upgrade'], left: 1, twoWay: [1, -1] });
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['game/rooms/upgrade'])));
    await loadLevel(page, 5);
    expect(await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Object.values(Globals.levelMap).some(m => (m.roomData._type || m.roomData.type) === 'upgrade');
    })).toBe(true);
});

test('bullet modifiers come with you to the next gun, and are never added twice', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const gun = id => pickUp(page, `rewards/items/guns/player/${id}.json`), mod = id => pickUp(page, `rewards/items/modifiers/bullets/${id}.json`);
    const look = () => page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); const { name, Bullet: b } = Globals.gun; return [name, !!b.homing, b.damage, !!b.pierce]; });
    await gun('geometry');
    const [geometry, , geoDamage] = await look();
    await gun('peashooter');
    const [pea, , peaDamage] = await look();
    await mod('homing');
    await mod('damage');
    expect(await look()).toEqual([pea, true, peaDamage + 1, false]);
    await gun('geometry');
    expect(await look()).toEqual([geometry, true, geoDamage + 1, false]);
    // The bullets really turn: fired right, with the only enemy straight below
    const turned = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js'), W = await import('/assets/js/modules/Weapons.js');
        const enemy = { x: 400, y: 5000, size: 10, hp: 5 };
        Object.assign(Globals.player, { x: 200, y: 200 });
        Globals.bullets = [];
        W.fireBullet(0, 8, 8, 0, 0);
        const before = Globals.bullets[0].vy;
        for (let i = 0; i < 10; i++) W.updateBulletsAndShards([enemy]);
        return [before, Globals.bullets[0].vy > 2];
    });
    expect(turned).toEqual([0, true]);
    // The dropped peashooter still has its two, and only gets the new one
    await mod('pierce');
    const dropped = await page.evaluate(async (pea) => {
        const { Globals } = await import('/assets/js/modules/Globals.js'), E = await import('/assets/js/modules/Entities.js');
        const item = Globals.groundItems.filter(i => i.data.savedConfig && i.data.name === pea).pop();
        Object.assign(Globals.player, { x: item.x, y: item.y });
        await E.pickupItem(item, 0);
        return !!item;
    }, pea);
    expect(dropped).toBe(true);
    expect(await look()).toEqual([pea, true, peaDamage + 1, true]);
    // A new run starts clean, and so does a fresh copy of the gun
    await page.evaluate(async () => { (await import('/assets/js/modules/Persistence.js')).forgetRun(); (await import('/assets/js/modules/Globals.js')).Globals.gun = {}; });
    await gun('geometry');
    expect(await look()).toEqual([geometry, false, geoDamage, false]);
    expect(errors).toEqual([]);
});

test('a remote bomb still goes off with Space after you leave the room and come back', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await pickUp(page, 'rewards/items/bombs/remote.json');
    const r = await page.evaluate(async () => {
        const at = p => import(`/assets/js/modules/${p}.js`);
        const { Globals } = await at('Globals'), B = await at('Bombs'), R = await at('Rooms');
        Globals.player.invuln = true;
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([x, y]) => Globals.levelMap[`${x},${y}`]);
        Globals.bombs = [];
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2, lastBomb: 0 });
        const dropped = await B.dropBomb();
        const before = JSON.stringify(Globals.bombs[0]);
        R.changeRoom(dx, dy);
        const away = Globals.bombs.length;
        R.changeRoom(-dx, -dy);
        const same = JSON.stringify(Globals.bombs[0]) === before;
        return { dropped, away, same };
    });
    expect(r).toEqual({ dropped: true, away: 0, same: true });
    await page.keyboard.down('Space');
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return !Globals.bombs.length || Globals.bombs[0].exploding; }, null, { timeout: 4000 });
    await page.keyboard.up('Space');
    expect(errors).toEqual([]);
});

// Drops kept giving the same few items. The pick inside a rarity is even, but the pools are small
// (only unlocked items drop), so the pick now steers away from what you hold and what just dropped.
test('a drop is even across its pool, and steers away from your gun and the last drops', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4); // Level 0 doesn't load the item list
    const r = await page.evaluate(async () => {
        const Pk = await import('/assets/js/modules/Pickups.js');
        const P = await import('/assets/js/modules/Persistence.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const t = window.allItemTemplates;
        const byName = n => t.find(i => i.name === n);
        const pools = () => Object.fromEntries(['common', 'uncommon', 'rare', 'legendary'].map(r => [r, Pk.dropPool(r).map(i => i.name).sort()]));

        // Fresh save: nothing unlocked
        P.saveUnlockedIds([]);
        const fresh = pools();
        // Every unlock owned
        const { unlocks } = await (await fetch('/json/rewards/unlocks/manifest.json')).json();
        const ids = [];
        for (const u of unlocks) { const d = await (await fetch(`/json/rewards/unlocks/${u}.json`)).json(); if (d.unlock) ids.push(d.unlock); }
        P.saveUnlockedIds(ids);
        const all = pools();
        // Items that can never drop, even with every unlock
        const inPool = new Set(['common', 'uncommon', 'rare', 'legendary'].flatMap(r => Pk.dropPool(r)));
        const unreachable = t.filter(i => i && !i.starter && !i.special && i.type !== 'unlock' && !i.isUnlockWrapper && !inPool.has(i)).map(i => i.name);

        // Even pick: 4 items, nothing held, no history
        Globals.recentDrops = [];
        const four = ['Shotgun', 'homing bullets', 'Bomb +1', 'Key +1'].map(byName);
        const counts = {};
        for (let i = 0; i < 4000; i++) { Globals.recentDrops = []; const n = Pk.pickDrop(four).name; counts[n] = (counts[n] || 0) + 1; }

        // Holding the geometry gun: a legendary drop picks something else while there is something else
        Globals.gun = { ...byName('geometry gun') };
        const legendary = Pk.dropPool('legendary');
        const heldPicks = new Set(Array.from({ length: 200 }, () => { Globals.recentDrops = []; return Pk.pickDrop(legendary).name; }));
        // ...but a pool of one still drops it
        const onlyOne = Pk.pickDrop([byName('geometry gun')]).name;

        // The last 3 drops are skipped while the pool has others
        Globals.gun = {};
        Globals.recentDrops = ['shotgun', 'homing'];
        const notRecent = new Set(Array.from({ length: 200 }, () => Pk.pickDrop(four).name));
        return { fresh, all, unreachable, counts, heldPicks: [...heldPicks], legendarySize: legendary.length, onlyOne, notRecent: [...notRecent].sort() };
    });
    console.log('drop pools, fresh save:', JSON.stringify(r.fresh));
    console.log('drop pools, every unlock:', JSON.stringify(r.all));
    expect(r.fresh.legendary).toEqual([]);
    // Unlocks whose id isn't the file name (geometrygun, goldenbomb, redbomb, remotebomb) now count
    expect(r.all.legendary).toEqual(expect.arrayContaining(['geometry gun', 'Golden Bomb']));
    expect(r.all.uncommon).toEqual(expect.arrayContaining(['red bomb', 'remote bomb']));
    // Every non-starter, non-special item has an unlock, so with them all it can drop
    expect(r.all.common).toEqual(expect.arrayContaining(['damage boost', 'pierce bullets', 'Wall Bounce', 'Critical Chance']));
    expect(r.all.uncommon).toEqual(expect.arrayContaining(['Bullet +1', 'curve', 'Max Keys+1', 'Max Red Shards+100']));
    expect(r.unreachable).toEqual([]);
    Object.values(r.counts).forEach(c => expect(c).toBeGreaterThan(850)); // ~1000 each
    expect(r.legendarySize).toBeGreaterThan(1);
    expect(r.heldPicks).not.toContain('geometry gun');
    expect(r.onlyOne).toBe('geometry gun');
    expect(r.notRecent).toEqual(['Bomb +1', 'Key +1']);
});

test('Wall Wrap: your shots leave through one wall and come back in at the other, once, in any room', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    await pickUp(page, 'rewards/items/modifiers/bullets/wallwrap.json');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { updateBulletsAndShards } = await import('/assets/js/modules/Weapons.js');
        const w = Globals.canvas.width;
        const shot = ownerType => ({ x: w - 2, y: 100, vx: 8, vy: 0, speed: 8, size: 4, ownerType, passThroughPlayer: true, createdAt: Date.now() });
        Globals.bullets = [shot('player')];
        const xs = [];
        for (let i = 0; i < 2; i++) { updateBulletsAndShards([]); xs.push(Globals.bullets[0] ? Math.round(Globals.bullets[0].x) : null); }
        for (let i = 0; i < 400 && Globals.bullets.length; i++) updateBulletsAndShards([]);
        const once = Globals.bullets.length === 0;
        Globals.bullets = [shot('enemy')]; // not theirs
        for (let i = 0; i < 2; i++) updateBulletsAndShards([]);
        return { on: !!Globals.gun.Bullet.wallWrap, xs, once, enemyGone: Globals.bullets.length === 0 };
    });
    expect(r.on).toBe(true);
    expect(r.xs[1]).toBeLessThan(30); // came back in on the left
    expect(r.once).toBe(true);
    expect(r.enemyGone).toBe(true);
});

test('Wall Wrap goes by the room as big as it is now: walls closing in, or a squeeze, and shots stop at those walls too', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    await pickUp(page, 'rewards/items/modifiers/bullets/wallwrap.json');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { updateBulletsAndShards } = await import('/assets/js/modules/Weapons.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        const w = Globals.canvas.width;
        Globals.roomShrinkSize = 150; // the walls have closed in 150 on every side
        const e = M.roomBounds();
        const shot = (x, ownerType = 'player') => ({ x, y: 300, vx: 8, vy: 0, speed: 8, size: 4, ownerType, passThroughPlayer: true, createdAt: Date.now() });
        Globals.bullets = [shot(w - 152)];
        updateBulletsAndShards([]); updateBulletsAndShards([]);
        const back = Globals.bullets[0] ? Math.round(Globals.bullets[0].x) : null;
        Globals.bullets = [shot(w - 152, 'enemy')];
        updateBulletsAndShards([]); updateBulletsAndShards([]);
        const enemyStopped = Globals.bullets.length === 0;
        Globals.roomShrinkSize = 0;
        return { e, back, enemyStopped };
    });
    expect(r.e.l).toBe(150);
    expect(r.back).toBeGreaterThan(150);       // came back in at the left wall as it is now...
    expect(r.back).toBeLessThan(180);          // ...not at the canvas edge, out in the void
    expect(r.enemyStopped).toBe(true);         // and other shots stop at the closed-in walls
});
