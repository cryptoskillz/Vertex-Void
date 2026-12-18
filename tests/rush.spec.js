const { test, expect } = require('@playwright/test');

// The standard room is 1280 x 720: a big window shows it full size beside the sidebar
test.use({ viewport: { width: 1920, height: 1080 } });
const { openGame, playLevel } = require('./helpers');

// Put the player in a made-up rush room, kill each wave as it comes, and note what happened
function fight(page, room) {
    return page.evaluate(async (room) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const Rw = await import('/assets/js/modules/Rewards.js');
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const until = async (fn, ms = 5000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await wait(10); return fn(); };
        const alive = () => Globals.enemies.filter(e => !e.isDead && e.type !== 'ghost');
        const p = Globals.player;
        p.invuln = true; p.x = 400; p.y = 500; p.roomX = 5; p.roomY = 5; // a spot with no saved enemies
        Object.assign(Globals.roomData, { obstacles: [], enemyCount: undefined, cleared: false, _speedGoal: undefined, speedGoal: undefined, item: undefined, enemies: [], rush: undefined }, room);
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.perfectStreak = Globals.noDamageStreak = 0;
        E.spawnEnemies();
        Rw.setAutoSpeedGoal(Globals.roomData, Globals.enemies);
        const total = Array.isArray(room.rush.waves) ? room.rush.waves.length : room.rush.waves;
        const waves = [], between = [], banners = [];
        for (let w = 1; w <= total; w++) {
            await until(() => alive().length > 0);
            waves.push(alive().map(e => e.templateId).sort());
            alive().forEach(e => { e.hp = 0; });
            await until(() => alive().length === 0);
            if (w < total) {
                await wait(60);
                between.push(R.isRoomLocked() && !Globals.roomData.cleared && Globals.noDamageStreak === 0);
                banners.push(document.getElementById('perfect').innerText);
            }
        }
        const cleared = await until(() => Globals.roomData.cleared);
        await wait(400);
        return { waves, between, banners, cleared, locked: R.isRoomLocked(), extra: alive().length, streak: Globals.noDamageStreak, hardness: Rw.roomHardness(), goal: Rw.speedGoalFor() };
    }, room);
}

test('a numbered rush repeats the room with one more enemy each wave, and clears after the last', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(2300); // room freeze
    const r = await fight(page, { hardness: 5, enemies: [{ type: 'grunt', count: 2 }], rush: { delay: 200, waves: 3 } });
    expect(r.waves.map(w => w.length)).toEqual([2, 3, 4]);
    expect(r.between).toEqual([true, true]);
    expect(r.banners).toEqual(['WAVE 2/3', 'WAVE 3/3']);
    expect(r).toMatchObject({ cleared: true, locked: false, extra: 0, streak: 1, hardness: 7 });
    expect(r.goal).toBeGreaterThan(12000); // three waves' worth
    expect(errors).toEqual([]);
});

test('listed waves spawn exactly what they say, including a gauntlet and a boss', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(2300); // room freeze
    const r = await fight(page, {
        hardness: 9, rush: {
            delay: 200, waves: [
                [{ type: 'grunt', count: 1 }, { type: 'tank', count: 1 }],
                [{ type: 'gauntlet', count: 1, x: 400, y: 170 }],
                [{ type: 'boss5', count: 1 }],
            ]
        }
    });
    expect(r.waves).toEqual([['grunt', 'tank'], ['gauntlet'], ['boss5']]);
    expect(r.between).toEqual([true, true]);
    expect(r).toMatchObject({ cleared: true, locked: false, extra: 0, hardness: 10 }); // capped
    expect(errors).toEqual([]);
});

test('waves never more than double, and a gauntlet counts its minions in the speed goal', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const W = await import('/assets/js/modules/RushWaves.js');
        const Rw = await import('/assets/js/modules/Rewards.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const count = w => w.reduce((n, g) => n + g.count, 0);
        const plain = {}, pad = {};
        Rw.setAutoSpeedGoal(plain, [{ maxHp: 6 }]);
        Rw.setAutoSpeedGoal(pad, [{ maxHp: 6, spawner: { maxMinions: 20, spawns: ['tank'] } }]);
        const key = Object.keys(Globals.roomTemplates).find(k => /13_rush/.test(k));
        return {
            sizes: W.rushWaves({ enemies: [{ type: 'grunt', count: 2 }], rush: { waves: 6 } }).map(count),
            off: W.rushWaves({ enemies: [{ type: 'grunt', count: 2 }], rush: { waves: 0 } }).length,
            more: pad._speedGoal > plain._speedGoal,
            room: W.rushWaves(Globals.roomTemplates[key]).map(w => w.some(g => g.type === 'gauntlet')),
        };
    });
    expect(r).toEqual({ sizes: [2, 3, 4, 4, 4, 4], off: 0, more: true, room: [false, true, false] });
});

test('the room editor sets rush waves, and keeps waves written in the JSON', async ({ page }) => {
    await page.goto('/editor.html');
    await expect(page.locator('#rewardPreview')).toContainText('Perfect:');
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const room = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue());
    };
    await page.selectOption('#entityTypeSelector', 'enemy');
    await page.locator('#entity-list > *', { hasText: 'grunt' }).first().click();
    const box = await page.locator('#editorCanvas').boundingBox();
    await page.mouse.click(box.x + 200, box.y + 400);
    await page.fill('#roomHardness', '5');
    await page.dispatchEvent('#roomHardness', 'change');
    await page.fill('#rushWaves', '3');
    await page.dispatchEvent('#rushWaves', 'change');
    expect((await room()).rush).toEqual({ delay: 1500, waves: 3 });
    await expect(page.locator('#rewardPreview')).toContainText('Hardness 7');
    await page.fill('#rushWaves', '0');
    await page.dispatchEvent('#rushWaves', 'change');
    expect((await room()).rush).toBeUndefined();

    // A room with its own wave lists
    const before = await (await page.request.get('/json/rooms/normal/13_rush/room.json')).json();
    page.on('dialog', d => d.accept());
    await page.selectOption('#entityTypeSelector', 'room');
    await page.locator('#entity-list > *', { hasText: 'normal/13_rush' }).click();
    await expect(page.locator('#rushNote')).toHaveText('3 custom waves (edit in JSON)');
    await page.fill('#rushDelay', '2000');
    await page.dispatchEvent('#rushDelay', 'change');
    expect((await room()).rush).toEqual({ delay: 2000, waves: before.rush.waves });
});

test('a wave entry with a chance only turns up that often: Mr Brood joins Mother Brood now and then', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(2300); // room freeze
    const room = chance => ({
        hardness: 9, rush: {
            delay: 200, waves: [
                [{ type: 'grunt', count: 1 }],
                [{ type: 'boss4', count: 1 }, { type: 'mrbrood', count: 1, chance }],
            ]
        }
    });
    const always = await fight(page, room(1));
    expect(always.waves).toEqual([['grunt'], ['boss4', 'mrbrood']]);
    expect(always.banners).toEqual(['MOTHER BROOD & MR BROOD']);
    const never = await fight(page, room(0));
    expect(never.waves).toEqual([['grunt'], ['boss4']]);
    expect(never.banners).toEqual(['MOTHER BROOD']);
    // The real boss rush has him at a small chance
    const rush = await page.evaluate(async () => (await (await fetch('/json/rooms/bosses/boss9/room.json')).json()).rush.waves.flat().find(g => g.type === 'mrbrood'));
    expect(rush.chance).toBeGreaterThan(0);
    expect(rush.chance).toBeLessThan(0.5);
    expect(errors).toEqual([]);
});

test('Mother Brood wears a bow and Mr Brood a top hat, drawn without errors', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const { boss4, mrbrood } = G.enemyTemplates;
        let drawn = 0;
        const fill = G.ctx.fill.bind(G.ctx);
        G.ctx.fill = (...a) => { drawn++; return fill(...a); };
        const before = () => { drawn = 0; };
        G.enemies = [{ ...JSON.parse(JSON.stringify(boss4)), x: 300, y: 300 }];
        before(); E.drawEnemies(); const bow = drawn;
        G.enemies = [{ ...JSON.parse(JSON.stringify(boss4)), wear: undefined, x: 300, y: 300 }];
        before(); E.drawEnemies(); const plain = drawn;
        G.enemies = [{ ...JSON.parse(JSON.stringify(mrbrood)), x: 300, y: 300 }];
        before(); E.drawEnemies(); const hat = drawn;
        G.ctx.fill = fill;
        G.enemies = [];
        return { bowWear: boss4.wear, hatWear: mrbrood.wear, extraForBow: bow - plain, hat: hat - plain };
    });
    expect(r).toMatchObject({ bowWear: 'bow', hatWear: 'tophat' });
    expect(r.extraForBow).toBeGreaterThanOrEqual(3); // two loops and the knot
    expect(r.hat).toBeGreaterThanOrEqual(1);
    expect(errors).toEqual([]);
});
