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
        // (the basic gun it replaced is on the floor too)
        await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.groundItems = []; });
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
        localStorage.setItem('current_gun', 'shotgun');
        localStorage.setItem('current_gun_config', JSON.stringify(shotgun));
        localStorage.setItem('current_bomb', 'golden');
        localStorage.setItem('current_bomb_config', JSON.stringify(golden));

        const loadout = P.loadLoadout();
        const legacyLeft = ['current_gun', 'current_gun_config', 'current_bomb', 'current_bomb_config'].filter(k => localStorage.getItem(k) !== null);
        return {
            gun: P.itemId(loadout.gun), pierce: loadout.gun?.Bullet?.pierce, bomb: P.itemId(loadout.bomb),
            stored: !!localStorage.getItem(P.LOADOUT_KEY),
            legacyLeft,
        };
    });
    expect(result).toEqual({
        gun: 'shotgun', pierce: true, bomb: 'golden', stored: true, legacyLeft: [],
    });
});

test('restarting after a death goes back to the basic gun', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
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
        const [dx, dy] = dirs.find(([dx, dy]) => { const r = Globals.levelMap[`${dx},${dy}`]; return r && !r.roomData.isSecret; }); // (nothing hurts you in the trophy room)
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
    expect(src).toContain('{ label: "REPLAY LEVEL", key: "0" }');
});

test('the HUD only shows what you have, and the first time a piece shows it is marked new', async ({ page }) => {
    const errors = await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['statsPanel'])));
    await playLevel(page, 1);
    const hud = (sel) => page.locator(sel);
    await expect(hud('#stats-panel')).toBeVisible();
    // Nothing yet: no keys, bombs, shards, gun or timers
    for (const sel of ['[data-piece="keys"]', '[data-piece="bombs"]', '#shards-container', '[data-piece="gun"]', '#speedy-timer', '#ghost-timer', '#timer'])
        await expect(hud(sel)).toBeHidden();
    // A key shows the key row, marked new, as icons
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.player.inventory.keys = 1; });
    await expect(hud('[data-piece="keys"]')).toBeVisible();
    await expect(hud('[data-piece="keys"]')).toHaveClass(/hud-new/);
    await expect(hud('#keys .hud-slot.on')).toHaveCount(1);
    await expect(hud('[data-piece="bombs"]')).toBeHidden();
    // Once seen, it stays after the key is spent, and is not new again
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.player.inventory.keys = 0; });
    await expect(hud('#keys .hud-slot.on')).toHaveCount(0);
    await expect(hud('[data-piece="keys"]')).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vv_hud_seen')))).toEqual(expect.arrayContaining(['stats', 'keys']));
    // The HUD sits beside the room, not over it
    const [card, room] = [await hud('#stats-panel').boundingBox(), await hud('#gameCanvas').boundingBox()];
    expect(card.x + card.width).toBeLessThanOrEqual(room.x);
    expect(errors).toEqual([]);
});

test('the debug tools are hidden until the ` key or the DEBUG button shows them', async ({ page }) => {
    const errors = await openGame(page);
    await expect(page.locator('#debug-panel')).toBeHidden();
    await page.keyboard.press('Backquote');
    await expect(page.locator('#debug-panel')).toBeVisible();
    await page.locator('#debug-toggle').click();
    await expect(page.locator('#debug-panel')).toBeHidden();
    await page.locator('#debug-toggle').click();
    // It remembers your choice through a reload
    await page.reload();
    await expect(page.locator('#debug-panel')).toBeVisible();
    expect(errors).toEqual([]);
});

test('timers and streaks stay in one row above the room, even in a small window', async ({ page }) => {
    await page.setViewportSize({ width: 870, height: 700 });
    const errors = await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['statsPanel', 'timer', 'perfectcount', 'nodamagecount', 'shootercount'])));
    await expect(page.locator('#shooter-count')).toBeVisible();
    await page.waitForTimeout(500); // let the chips finish popping in
    const room = await page.locator('#gameCanvas').boundingBox();
    const chips = await page.locator('#hud-top .hud-chip:visible').all();
    const boxes = await Promise.all(chips.map(c => c.boundingBox()));
    for (const b of boxes) {
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height).toBeLessThanOrEqual(room.y);
    }
    expect(Math.max(...boxes.map(b => b.y)) - Math.min(...boxes.map(b => b.y))).toBeLessThan(20); // one row
    expect(errors).toEqual([]);
});

test('a streak bumps when it goes up and shakes when it resets; a ghost leaves only a big ghost timer', async ({ page }) => {
    const errors = await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['statsPanel', 'timer', 'perfectcount', 'ghosttimer'])));
    await playLevel(page, 1);
    const set = (fn) => page.evaluate(async (src) => { const { Globals } = await import('/assets/js/modules/Globals.js'); new Function('G', src)(Globals); }, fn);
    await expect(page.locator('#perfect-count')).toBeVisible();
    await set('G.perfectStreak = 2');
    await expect(page.locator('#perfect-count')).toHaveClass(/hud-bump/);
    await page.waitForTimeout(700);
    await set('G.perfectStreak = 0');
    await expect(page.locator('#perfect-count')).toHaveClass(/hud-shake/);
    // The ghost turns up: only its timer is left, and it is big
    await set("G.enemies.push({ type: 'ghost', isDead: false, x: -999, y: -999, size: 1, hp: 1 }); G.ghostTimerActive = true");
    await expect(page.locator('#ui')).toHaveClass(/hud-ghost-mode/);
    await expect(page.locator('#ghost-timer')).toBeVisible();
    for (const sel of ['#stats-panel', '#timer', '#perfect-count']) await expect(page.locator(sel)).toBeHidden();
    const size = await page.locator('#gt-val').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThan(30);
    expect(errors).toEqual([]);
});

test('without the ghost timer, the Keeper asks how long it has been instead (once a run)', async ({ page }) => {
    const errors = await openGame(page);
    const appear = () => page.evaluate(async () => (await import('/assets/js/modules/Events.js')).emit('ghostAppeared', { x: 0, y: 0 }));
    await page.evaluate(() => localStorage.setItem('narrator_said', JSON.stringify(['firstGhost'])));
    await playLevel(page, 1);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush()); // skip the level intro
    await appear();
    await expect(page.locator('#narrator')).toContainText('how long has it been?', { timeout: 8000 });
    await expect(page.locator('#ghost-timer')).toBeHidden();
    // With the timer unlocked, the timer answers the question instead
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['ghosttimer'])));
    await playLevel(page, 1);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush());
    await appear();
    await page.waitForTimeout(1500);
    await expect(page.locator('#narrator')).not.toContainText('how long');
    expect(errors).toEqual([]);
});

test('the debug "Edit this room" button opens the room you are in, in the editor', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    const room = await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return { file: Globals.roomData._file, name: Globals.roomData.name }; });
    expect(room.file).toMatch(/^json\/.+\.json$/);
    await page.keyboard.press('Backquote');
    const [editor] = await Promise.all([page.waitForEvent('popup'), page.getByText(/EDIT THIS ROOM/).click()]);
    await expect(editor).toHaveURL(/editor\.html\?room=/);
    await expect(editor.locator('#roomName')).toHaveValue(room.name);
    expect(errors).toEqual([]);
});

test('select-all during play does not highlight the HUD', async ({ page }) => {
    const errors = await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['statsPanel', 'timer'])));
    await expect(page.locator('#timer')).toBeVisible();
    await page.keyboard.press('ControlOrMeta+a');
    await page.evaluate(() => document.execCommand('selectAll'));
    expect(await page.evaluate(() => String(getSelection()).trim())).toBe('');
    expect(errors).toEqual([]);
});

test('door outlines are a debug switch, off by default', async ({ page }) => {
    const errors = await openGame(page);
    await page.keyboard.press('Backquote');
    await expect(page.getByText('SHOW DOOR OUTLINES (OFF)')).toBeVisible();
    expect(await page.evaluate(async () => (await import('/assets/js/modules/HUD.js')).doorOutlinesOn())).toBe(false);
    await page.getByText('SHOW DOOR OUTLINES (OFF)').click();
    await expect(page.getByText('SHOW DOOR OUTLINES (ON)')).toBeVisible();
    expect(await page.evaluate(async () => (await import('/assets/js/modules/HUD.js')).doorOutlinesOn())).toBe(true);
    expect(errors).toEqual([]);
});


test('pause stops the music and Continue brings it back', async ({ page }) => {
    const errors = await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['music'])));
    await playLevel(page, 1);
    const music = () => page.evaluate(async () => {
        const { introMusic } = await import('/assets/js/modules/Audio.js');
        return window.__fake ? window.__fake.paused : introMusic.paused;
    });
    // Browsers block real playback in tests, so stand in for the audio element's play/pause
    await page.evaluate(async () => {
        const { introMusic } = await import('/assets/js/modules/Audio.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.musicMuted = false;
        window.__fake = { paused: false };
        Object.defineProperty(introMusic, 'paused', { get: () => window.__fake.paused, configurable: true });
        introMusic.pause = () => { window.__fake.paused = true; };
        introMusic.play = () => { window.__fake.paused = false; return Promise.resolve(); };
    });
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).gameMenu());
    expect(await music()).toBe(true);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).goContinue());
    expect(await music()).toBe(false);
    expect(errors).toEqual([]);
});

test('P while paused does nothing but play the can\'t-do-it sound', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    const state = () => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState);
    await page.evaluate(async () => {
        const { SFX } = await import('/assets/js/modules/Audio.js');
        window.__cant = 0;
        SFX.cantDoIt = () => { window.__cant++; };
    });
    await page.locator('#gameCanvas').focus();
    await page.keyboard.press('KeyP');
    await expect.poll(state).toBe(3); // paused
    await page.keyboard.press('KeyP');
    await page.waitForTimeout(300);
    expect(await state()).toBe(3); // still paused, not un-paused and paused again
    expect(await page.evaluate(() => window.__cant)).toBe(1);
    await page.keyboard.press('KeyC');
    await expect.poll(state).toBe(1);
    await page.waitForTimeout(300);
    expect(await state()).toBe(1);
    expect(errors).toEqual([]);
});

test('during play, Cmd/Ctrl shortcuts like bookmark (D) are blocked but reload is not, and losing focus pauses', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 2);
    await page.waitForTimeout(500);
    const blocked = (code, mods) => page.evaluate(([code, mods]) => {
        const e = new KeyboardEvent('keydown', { code, key: code.slice(-1).toLowerCase(), bubbles: true, cancelable: true, ...mods });
        window.dispatchEvent(e);
        return e.defaultPrevented;
    }, [code, mods]);
    expect(await blocked('KeyD', { metaKey: true })).toBe(true);
    expect(await blocked('KeyS', { ctrlKey: true })).toBe(true);
    expect(await blocked('KeyI', { metaKey: true, altKey: true })).toBe(false);
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState)).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expect(page.locator('#overlayTitle')).toHaveText('Paused');
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState)).toBe(3);
    expect(errors).toEqual([]);
});

test('the modifiers panel is an unlock: under the minimap it lists your gun modifiers and your upgrades', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 2);
    await page.waitForTimeout(400);
    await expect(page.locator('#mods-card')).toBeHidden();
    await page.evaluate(() => localStorage.setItem('game_upgrades', JSON.stringify([{ type: 'perk', attr: 'magnet', amount: 1 }, { type: 'perk', attr: 'magnet', amount: 1 }])));
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.gameData.showModPanel = true; });
    await pickUp(page, 'rewards/items/modifiers/bullets/wallbounce.json');
    await pickUp(page, 'rewards/items/modifiers/bullets/damage.json');
    await pickUp(page, 'rewards/items/modifiers/bullets/damage.json');
    await expect(page.locator('#mods-card')).toBeVisible();
    await expect(page.locator('#mods-gun')).toContainText('WALL BOUNCE', { timeout: 5000 });
    await expect(page.locator('#mods-gun')).toContainText('x2');
    await expect(page.locator('#mods-player')).toContainText(/MAGNET.*x2/i);
    // And your stats as they are now, with how far each has moved since the run started
    await expect(page.locator('#mods-stats')).toContainText(/SPEED.*SIZE.*HEALTH.*DAMAGE.*FIRE RATE.*RANGE.*SHOT SPEED.*SHOT SIZE/s);
    await expect(page.locator('#mods-stats')).toContainText(/DAMAGE\s*\S+\s*\+\d+%/);
    expect(errors).toEqual([]);
});

test('New Run starts from the start level (level 4 once the intros are beaten), not the level you are on; Replay Level stays put', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    const levelNow = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { Save, KEYS } = await import('/assets/js/modules/Storage.js');
        return Globals.isInitializing || Globals.gameState !== 1 ? null : Save.str(KEYS.CURRENT_LEVEL) || Globals.gameData.startLevel;
    });
    // Intros beaten: the start level unlock says level 4
    await page.evaluate(async () => {
        const { Save, KEYS } = await import('/assets/js/modules/Storage.js');
        const u = Save.json(KEYS.UNLOCKS, {});
        u['game.json'] = { ...(u['game.json'] || {}), startLevel: 'json/levels/4.json' };
        Save.set(KEYS.UNLOCKS, u);
        const { Globals } = await import('/assets/js/modules/Globals.js');
        await Globals.restartGame(false); // Replay Level
    });
    await expect.poll(levelNow, { timeout: 15000 }).toContain('levels/6.json');
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); await Globals.newRun(); });
    await expect.poll(levelNow, { timeout: 15000 }).toContain('levels/4.json');
});

test('bouncing off an enemy while you cannot be hurt still thuds (a few times a second at most); hurt, it is the hurt sound', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { SFX } = await import('/assets/js/modules/Audio.js');
        const E = await import('/assets/js/modules/Entities.js');
        const heard = [];
        const bump = SFX.bump, hurt = SFX.playerHit;
        SFX.bump = () => heard.push('bump'); SFX.playerHit = () => heard.push('hurt');
        const en = { x: 400, y: 300, size: 20, damage: 1 };
        const p = Globals.player;
        Object.assign(p, { x: 405, y: 300, invulnUntil: Date.now() + 5000, invuln: false, hp: 5 });
        E.playerHit(en, true, true);
        Object.assign(p, { x: 405, y: 300 });
        E.playerHit(en, true, true);          // pressed against it: no second thud yet
        const whileSafe = [...heard];
        heard.length = 0;
        Object.assign(p, { x: 405, y: 300, invulnUntil: 0, nextBump: 0 });
        E.playerHit(en, true, true);
        SFX.bump = bump; SFX.playerHit = hurt;
        return { whileSafe, hurt: heard };
    });
    expect(r.whileSafe).toEqual(['bump']);
    expect(r.hurt).toEqual(['hurt']);
});
