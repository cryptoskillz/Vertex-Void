const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp, completeLevel, loadout } = require('./helpers');

test.describe('Game', () => {
    test('loads Level 0 without errors', async ({ page }) => {
        const errors = await openGame(page);
        await expect(page).toHaveTitle('Vertex Void');
        await expect.poll(() => page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            return { level: localStorage.getItem('rogue_current_level'), rooms: Object.keys(Globals.levelMap).length };
        })).toEqual({ level: 'json/levels/0.json', rooms: 1 });
        expect(errors).toEqual([]);
    });

    test('bomb survives the welcome screen (Level 2 -> 3)', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 2);
        await pickUp(page, 'rewards/items/bombs/normal.json');
        expect((await loadout(page)).bombType).toBe('normal');

        await completeLevel(page, { nextLevel: 'json/levels/3.json', welcomeScreen: true });
        await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));

        const after = await loadout(page);
        expect(after.bombType).toBe('normal');
        expect(after.bombName).toBe('normal bomb');
    });

    test('gun keeps modifiers through the welcome screen', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 2);
        await pickUp(page, 'rewards/items/guns/player/peashooter.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/pierce.json');

        await completeLevel(page, { nextLevel: 'json/levels/3.json', welcomeScreen: true });
        await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));

        const after = await loadout(page);
        expect(after.gunType).toBe('peashooter');
        expect(after.pierce).toBe(true);
    });

    test('gun keeps modifiers between continuous levels (4 -> 5)', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        await pickUp(page, 'rewards/items/guns/player/peashooter.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/damage.json');
        const before = await loadout(page);

        await completeLevel(page, { nextLevel: 'json/levels/5.json', welcomeScreen: false });

        const after = await loadout(page);
        expect(after.gunType).toBe('peashooter');
        expect(after.damage).toBe(before.damage);
    });

    test('a dropped gun keeps its modifiers and its name', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        await pickUp(page, 'rewards/items/guns/player/360.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/pierce.json');
        await pickUp(page, 'rewards/items/guns/player/shotgun.json');

        const dropped = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Entities.js');
            const P = await import('/assets/js/modules/Persistence.js');
            const item = Globals.groundItems.find(i => i.data.type === 'gun');
            const name = item.data.name;
            await E.pickupItem(item, 0);
            return { name, gunType: P.gunId(), pierce: Globals.gun.Bullet.pierce };
        });
        expect(dropped.name).toBe('360 gun');
        expect(dropped.gunType).toBe('360');
        expect(dropped.pierce).toBe(true);
    });

    test('home door needs the house key, matrix door needs the matrix key', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        const result = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Entities.js');
            const tryDoor = (lock, inv) => {
                Globals.enemies = [];
                Globals.roomData.doors = { left: { active: 1, locked: lock } };
                Object.assign(Globals.player.inventory, { houseKey: false, matrixKey: false }, inv);
                Object.assign(Globals.player, { x: 25, y: Globals.canvas.height / 2, lastMoveX: -1, lastMoveY: 0 });
                Globals.keys['Space'] = true;
                E.updateUse();
                return Globals.roomData.doors.left.locked;
            };
            return {
                homeWithHouseKey: tryDoor(2, { houseKey: true }),
                homeWithMatrixKey: tryDoor(2, { matrixKey: true }),
                matrixWithMatrixKey: tryDoor(3, { matrixKey: true }),
                matrixWithHouseKey: tryDoor(3, { houseKey: true }),
            };
        });
        expect(result).toEqual({ homeWithHouseKey: 0, homeWithMatrixKey: 2, matrixWithMatrixKey: 0, matrixWithHouseKey: 3 });
    });
});

test('9 on the game over screen starts a new run', async ({ page }) => {
    await openGame(page);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const G = await import('/assets/js/modules/Game.js');
        Globals.player.hp = 0;
        G.gameOver();
    });
    await expect(page.locator('#overlay')).toBeVisible();
    const seedBefore = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed);
    await page.keyboard.press('Digit9');
    await expect.poll(() => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Globals.gameState === 1 && !Globals.isInitializing && Globals.player.hp > 0;
    })).toBe(true);
    await expect(page.locator('#overlay')).toBeHidden();
    // If a load was still running when 9 was pressed, the new run starts just after it: wait for its seed
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed)).not.toBe(seedBefore);
});

test('an old save (current_/base_ gun keys) is migrated into the new loadout keys', async ({ page }) => {
    await openGame(page);
    const result = await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Persistence.js');
        const shotgun = await (await fetch('/json/rewards/items/guns/player/shotgun.json')).json();
        shotgun.Bullet = { ...shotgun.Bullet, pierce: true };
        const golden = await (await fetch('/json/rewards/items/bombs/golden.json')).json();
        localStorage.removeItem(P.LOADOUT_KEY);
        localStorage.removeItem(P.CHECKPOINT_KEY);
        localStorage.setItem('current_gun', 'shotgun');
        localStorage.setItem('current_gun_config', JSON.stringify(shotgun));
        localStorage.setItem('current_bomb', 'golden');
        localStorage.setItem('current_bomb_config', JSON.stringify(golden));
        localStorage.setItem('base_gun', 'peashooter');
        localStorage.setItem('base_gun_config', JSON.stringify({ name: 'peashooter', location: 'rewards/items/guns/player/peashooter.json', Bullet: {} }));

        const loadout = P.loadLoadout();
        const checkpoint = P.loadCheckpoint();
        const legacyLeft = ['current_gun', 'current_gun_config', 'current_bomb', 'current_bomb_config',
            'base_gun', 'base_gun_config'].filter(k => localStorage.getItem(k) !== null);
        return {
            gun: P.itemId(loadout.gun), pierce: loadout.gun?.Bullet?.pierce, bomb: P.itemId(loadout.bomb),
            checkpointGun: P.itemId(checkpoint.gun),
            stored: !!localStorage.getItem(P.LOADOUT_KEY) && !!localStorage.getItem(P.CHECKPOINT_KEY),
            legacyLeft,
        };
    });
    expect(result).toEqual({
        gun: 'shotgun', pierce: true, bomb: 'golden', checkpointGun: 'peashooter', stored: true, legacyLeft: [],
    });
});

test('restarting after a death goes back to the checkpoint gun', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    // The first gun of a run becomes the checkpoint; later guns don't replace it
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    await pickUp(page, 'rewards/items/guns/player/shotgun.json');
    expect((await loadout(page)).gunType).toBe('shotgun');
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).restartGame(false));
    await expect.poll(async () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return !Globals.isInitializing && Globals.gameState;
    })).toBeTruthy();
    await page.waitForTimeout(300);
    expect((await loadout(page)).gunType).toBe('peashooter');
});

test('New Game wipes progress and upgrades but keeps settings', async ({ page }) => {
    await openGame(page);
    const left = await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Persistence.js');
        const keys = ['vv_loadout', 'vv_loadout_checkpoint', 'game_unlocked_ids', 'game_unlocks', 'rogue_stats',
            'currency_red', 'game_upgrades', 'upgrade_permanent_maxHp', 'upgrade_amountSpent_speed', 'current_gun_config'];
        keys.forEach(k => localStorage.setItem(k, '1'));
        localStorage.setItem('music_muted', 'true');
        P.hardReset();
        return { wiped: keys.filter(k => localStorage.getItem(k) !== null), muted: localStorage.getItem('music_muted') };
    });
    expect(left).toEqual({ wiped: [], muted: 'true' });
});

test('game moments are announced on the event bus', async ({ page }) => {
    await openGame(page);
    await page.evaluate(async () => {
        const Ev = await import('/assets/js/modules/Events.js');
        window.__events = [];
        Object.values(Ev.EVENTS).forEach(name => Ev.on(name, (data) => window.__events.push(name)));
    });
    await playLevel(page, 4);
    await pickUp(page, 'rewards/items/guns/player/shotgun.json');
    const seen = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const G = await import('/assets/js/modules/Game.js');
        const E = await import('/assets/js/modules/Entities.js');
        // Walk into a neighbouring room
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const [dx, dy] = dirs.find(([dx, dy]) => Globals.levelMap[`${dx},${dy}`]);
        G.changeRoom(dx, dy);
        Globals.player.invulnUntil = 0;
        E.takeDamage(1);
        Globals.player.hp = 0;
        G.gameOver();
        return window.__events;
    });
    for (const name of ['runStarted', 'itemPickedUp', 'roomEntered', 'playerHurt', 'gameOver']) {
        expect(seen).toContain(name);
    }
});

test('the player moves at the same speed on a 120Hz screen', async ({ page }) => {
    // Fake a 120Hz display: animation frames every ~8ms
    await page.addInitScript(() => {
        window.requestAnimationFrame = (cb) => setTimeout(() => cb(performance.now()), 1000 / 120);
    });
    await openGame(page);
    await playLevel(page, 4);
    await page.waitForTimeout(2500); // room freeze
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.player.x = 100;
        const x0 = Globals.player.x;
        const t0 = performance.now();
        Globals.keys['KeyD'] = true;
        await new Promise(res => setTimeout(res, 400));
        Globals.keys['KeyD'] = false;
        return { moved: Globals.player.x - x0, ms: performance.now() - t0, speed: Globals.player.speed };
    });
    const expected = r.speed * 60 * (r.ms / 1000); // pixels at 60 updates a second
    expect(r.moved).toBeGreaterThan(expected * 0.6);
    expect(r.moved).toBeLessThan(expected * 1.35);
});

test('speech bubbles stay on screen and last a few seconds', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const U = await import('/assets/js/modules/Utils.js');
        const UI = await import('/assets/js/modules/UI.js');
        Globals.floatingTexts = [];
        const enemy = { x: 10, y: 5, size: 20, isDead: false };
        U.spawnFloatingText(enemy.x, enemy.y - 40, 'I will find you, eventually', 'black', 'speech', enemy);
        const seconds = 1 / Globals.floatingTexts[0].decay / 60;
        // Draw it now (synchronously) and look for the white bubble in the top-left corner
        Globals.ctx.fillStyle = '#000';
        Globals.ctx.fillRect(0, 0, 200, 120);
        UI.drawFloatingTexts();
        const d = Globals.ctx.getImageData(0, 0, 200, 120).data;
        let white = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) white++;
        return { seconds, white };
    });
    expect(r.seconds).toBeGreaterThanOrEqual(2.5);
    // A bubble drawn off screen would leave no white pixels here
    expect(r.white).toBeGreaterThan(300);
});

test("a full-HP pickup says why it can't be taken and shakes", async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        Globals.player.hp = Globals.player.maxHp;
        const data = await (await fetch('/json/rewards/items/modifiers/player/addhp.json')).json();
        const item = { x: Globals.player.x, y: Globals.player.y, data };
        Globals.groundItems.push(item);
        Globals.floatingTexts = [];
        await E.pickupItem(item, 0);
        return { stillThere: Globals.groundItems.includes(item), shaking: !!item.cantPickupAt, text: Globals.floatingTexts.map(f => f.text) };
    });
    expect(r).toEqual({ stillThere: true, shaking: true, text: ['HP FULL'] });
});

test('a speech bubble disappears when its enemy dies or you change room', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const U = await import('/assets/js/modules/Utils.js');
        const UI = await import('/assets/js/modules/UI.js');
        const G = await import('/assets/js/modules/Game.js');
        const enemy = { x: 300, y: 300, size: 20, isDead: false };
        Globals.enemies.push(enemy);
        Globals.floatingTexts = [];
        U.spawnFloatingText(enemy.x, enemy.y - 40, 'hello', 'black', 'speech', enemy);
        UI.updateFloatingTexts();
        const whileAlive = Globals.floatingTexts.length;
        enemy.isDead = true;
        UI.updateFloatingTexts();
        const afterDeath = Globals.floatingTexts.length;

        const other = { x: 300, y: 300, size: 20, isDead: false };
        Globals.enemies.push(other);
        U.spawnFloatingText(other.x, other.y - 40, 'bye', 'black', 'speech', other);
        const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => Globals.levelMap[`${dx},${dy}`]);
        G.changeRoom(dx, dy);
        return { whileAlive, afterDeath, afterRoomChange: Globals.floatingTexts.filter(f => f.type === 'speech').length };
    });
    expect(r).toEqual({ whileAlive: 1, afterDeath: 0, afterRoomChange: 0 });
});

test('pass-through bullets go through the player instead of pushing them', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await pickUp(page, 'rewards/items/modifiers/bullets/passthrough.json');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        const flag = Globals.gun.Bullet.passThroughPlayer;
        Globals.bullets = [];
        W.spawnBullet(Globals.player.x, Globals.player.y, 0, 0, Globals.gun, 'player');
        const b = Globals.bullets[Globals.bullets.length - 1];
        b.hasLeftPlayer = true;
        b.createdAt = 0;
        Globals.player.vx = 0;
        W.updateBulletsAndShards([]);
        return { flag, stillThere: Globals.bullets.includes(b), pushed: Globals.player.vx !== 0 };
    });
    expect(r).toEqual({ flag: true, stillThere: true, pushed: false });
});

test('9 during play starts a new run, N no longer does, and the hints say 9 and 0', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await page.waitForTimeout(300);
    const seedBefore = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed);
    // N (next to B for bomb) must not start a new run any more
    await page.keyboard.down('KeyN');
    await page.waitForTimeout(100);
    await page.keyboard.up('KeyN');
    await page.waitForTimeout(300);
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed)).toBe(seedBefore);
    await page.keyboard.down('Digit9');
    await page.waitForTimeout(100);
    await page.keyboard.up('Digit9');
    await expect.poll(() => page.evaluate(async (before) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return !Globals.isInitializing && Globals.gameState === 1 && Globals.seed !== before;
    }, seedBefore)).toBe(true);
    const src = await (await page.request.get('/assets/js/modules/UI.js')).text();
    expect(src).toContain('{ label: "NEW RUN", key: "9" }');
    expect(src).toContain('{ label: "RESTART", key: "0" }');
});
