// Levels 6 to 10: the maze, the ghost chase, crazy rooms, the boss rush, the Transformer, the ending,
// Permanence Mode and the narrator
const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

// Everything the tests need, on window
async function tools(page) {
    // startGame carries on loading in the background, then spawns the room's enemies again
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isGameStarting; });
    await page.evaluate(async () => {
        const at = p => import(`/assets/js/modules/${p}.js`);
        const { Globals } = await at('Globals');
        window.T = {
            Globals, E: await at('Enemies'), L: await at('Level'), R: await at('Rooms'),
            here: () => `${Globals.player.roomX},${Globals.player.roomY}`,
            step: (a, b) => { const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number); return [bx - ax, by - ay]; },
            go: (to) => { const [dx, dy] = T.step(T.here(), to); T.R.changeRoom(dx, dy); },
            safe: () => { Globals.player.hp = Globals.player.maxHp = 1e6; },
        };
    });
}

test('maze: a wrong door takes you back to the start, and the right way gets you to the boss', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 6);
    await tools(page);
    const r = await page.evaluate(() => {
        T.safe();
        const { Globals } = T, out = {};
        const path = Globals.goldenPath;
        out.music = Globals.levelMusic;
        // The first golden room with a wrong plain room beside it, going forwards
        const D = [[0, -1], [0, 1], [-1, 0], [1, 0]];
        const wrongFrom = i => D.map(([x, y]) => { const [a, b] = path[i].split(',').map(Number); return `${a + x},${b + y}`; })
            .find(c => Globals.levelMap[c] && !path.includes(c) && (Globals.levelMap[c].roomData._type || 'normal') === 'normal' && !Globals.levelMap[c].roomData.isSecret);
        const i = path.findIndex((c, n) => n > 0 && n < path.length - 1 && wrongFrom(n));
        out.names = Object.values(Globals.levelMap).filter(m => !m.roomData.isBoss && !m.roomData.isSecret && (m.roomData._type || 'normal') === 'normal').slice(1).every(m => m.roomData.name.endsWith('deja vu'));
        out.hasWrong = i > 0;
        if (i > 0) {
            path.slice(1, i + 1).forEach(T.go);
            out.reached = T.here() === path[i];
            T.go(wrongFrom(i));
            out.home = T.here();
            out.centred = Globals.player.x === Globals.canvas.width / 2 && Globals.player.y === Globals.canvas.height / 2;
            out.banner = document.getElementById('perfect').innerText;
            out.reset = !Globals.goldenPathFailed && Globals.goldenPathIndex === 0;
            out.startClear = Globals.enemies.length === 0;
        }
        path.slice(1).forEach(T.go);
        out.atBoss = T.here() === path[path.length - 1];
        out.stillPerfect = !Globals.goldenPathFailed;
        return out;
    });
    expect(r).toEqual({ music: 'assets/music/74.mp3', names: true, hasWrong: true, reached: true, home: '0,0', centred: true, banner: 'DEJA VU', reset: true, startClear: true, atBoss: true, stillPerfect: true });
    expect((await page.request.get('/assets/music/74.mp3')).ok()).toBe(true);
    expect(errors).toEqual([]);
});

test('maze: every room off the path can still be reached', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 6);
    await tools(page);
    const bad = await page.evaluate(async () => {
        const { isWrongTurn } = await import('/assets/js/modules/Maze.js');
        const { Globals } = T, bad = [];
        for (let s = 0; s < 40; s++) {
            T.L.generateLevel(15);
            const path = Globals.goldenPath;
            Object.keys(Globals.levelMap).forEach(c => {
                const m = Globals.levelMap[c], type = m.roomData._type;
                if (path.includes(c) || !['shop', 'trophy', 'secret'].includes(type)) return;
                const beside = path.filter(p => { const [x, y] = T.step(p, c); return Math.abs(x) + Math.abs(y) === 1; });
                if (!beside.length || isWrongTurn(beside[0], c)) bad.push(`${s} ${type} ${c}`);
            });
        }
        return bad;
    });
    expect(bad).toEqual([]);
});

test('ghost chase: no shortcuts to the exit, whatever the layout', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 7);
    await tools(page);
    const bad = await page.evaluate(() => {
        const { Globals } = T, bad = [];
        const D = { top: [0, -1, 'bottom'], bottom: [0, 1, 'top'], left: [-1, 0, 'right'], right: [1, 0, 'left'] };
        for (let s = 0; s < 60; s++) {
            T.L.generateLevel(12);
            const map = Globals.levelMap, path = Globals.goldenPath, boss = path[path.length - 1];
            const dist = { '0,0': 0 }, q = ['0,0'];
            while (q.length) {
                const c = q.shift(), [x, y] = c.split(',').map(Number);
                for (const d in D) {
                    const n = `${x + D[d][0]},${y + D[d][1]}`;
                    if (!map[n] || dist[n] !== undefined || !map[c].roomData.doors[d]?.active || !map[n].roomData.doors[D[d][2]]?.active) continue;
                    dist[n] = dist[c] + 1; q.push(n);
                }
            }
            if (path.length !== 13) bad.push(`${s}: path ${path.length}`);
            if (dist[boss] !== path.length - 1) bad.push(`${s}: exit ${dist[boss]} away`);
            Object.keys(map).forEach(c => { if (dist[c] === undefined) bad.push(`${s}: ${c} cut off`); });
        }
        return bad;
    });
    expect(bad).toEqual([]);
});

test('ghost chase: she follows through every door, the doors stay open, and the last room is just a portal', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 7);
    await tools(page);
    const ghost = () => page.evaluate(() => { const g = T.Globals.enemies.find(e => e.type === 'ghost' && !e.isDead); return g ? { speed: g.speed, locked: T.R.isRoomLocked(), others: T.Globals.enemies.length - 1, cleared: !!T.Globals.roomData.cleared } : null; });
    await page.waitForTimeout(3000);
    expect(await ghost()).toBeNull(); // not in the start room
    let last = 0;
    for (const n of [1, 2, 3, 4]) {
        await page.evaluate(n => { T.safe(); T.Globals.player.invuln = true; T.go(T.Globals.goldenPath[n]); T.Globals.enemies.forEach(e => { e.hp = 1e6; }); }, n); // (bumping into you would kill the small ones)
        await expect.poll(ghost, { timeout: 6000 }).not.toBeNull();
        const g = await ghost();
        expect(g.locked).toBe(false);
        expect(g.others).toBeGreaterThan(0); // the room's own enemies are still there
        expect(g.cleared).toBe(false);
        expect(g.speed).toBeGreaterThanOrEqual(last);
        last = g.speed;
    }
    expect(last).toBeGreaterThan(1.5);
    expect(last).toBeLessThan(4);
    // Pausing still works with her about
    await page.keyboard.press('p');
    await expect.poll(() => page.evaluate(() => T.Globals.gameState)).not.toBe(1);
    await page.keyboard.press('c'); // continue (P while paused does nothing)
    await expect.poll(() => page.evaluate(() => T.Globals.gameState)).toBe(1);
    await page.evaluate(() => { const p = T.Globals.goldenPath; for (let i = 5; i < p.length; i++) T.go(p[i]); });
    await expect.poll(() => page.evaluate(() => T.Globals.portal.active)).toBe(true);
    expect(await page.evaluate(() => ({ boss: T.Globals.enemies.length, next: T.Globals.roomData.nextLevel }))).toEqual({ boss: 0, next: 'json/levels/12.json' }); // (Twist of Fate, then Crazy Rooms)
    expect(errors).toEqual([]);
});

for (const modifier of ['rotate', 'spiral', 'dizzy']) test(`crazy rooms: every normal room has a twist, and a ${modifier} room swings back when beaten`, async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 8);
    await tools(page);
    const mods = await page.evaluate(() => Object.entries(T.Globals.levelMap).filter(([c, m]) => c !== '0,0' && (m.roomData._type || 'normal') === 'normal').map(([, m]) => m.roomData.modifier || null));
    expect(mods.length).toBeGreaterThan(5);
    expect(mods).not.toContain(null);

    await page.evaluate((modifier) => {
        T.safe();
        // (not a scroll room: that one's view moves, which is a translate, not the turn we look for)
        const path = T.Globals.goldenPath, at = path.slice(1).find(c => !T.Globals.levelMap[c].roomData.scroll) || path[1];
        const room = T.Globals.levelMap[at].roomData;
        Object.assign(room, { modifier, rush: undefined, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100 }] });
        T.go(at);
    }, modifier);
    const turn = () => page.evaluate(() => T.Globals.canvas.style.transform);
    await expect.poll(turn, { timeout: 8000 }).toMatch(/rotate\((?!0\.)\d/);
    // (anything that dies in a room's first second is brought back to life, see updateRoomLock)
    await page.waitForFunction(() => Date.now() > T.Globals.roomFreezeUntil + 1200 && T.Globals.enemies.every(e => !e.frozen));
    // All of it stays on screen
    const box = await page.evaluate(() => { const b = T.Globals.canvas.getBoundingClientRect(); return b.width <= innerWidth + 1 && b.height <= innerHeight + 1; });
    expect(box).toBe(true);
    const walls = () => page.evaluate(() => T.Globals.roomShrinkSize);
    if (modifier === 'spiral') await expect.poll(walls).toBeGreaterThan(1);
    else expect(await walls()).toBe(0);
    await page.evaluate(() => T.Globals.enemies.forEach(e => { e.hp = 0; }));
    await expect.poll(turn, { timeout: 8000 }).toBe('');
    await expect.poll(walls).toBe(0);
    expect(errors).toEqual([]);
});

test('boss rush: every boss in turn, and only the last one sets off the curse', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await openGame(page);
    await playLevel(page, 9);
    await tools(page);
    await page.evaluate(() => { T.safe(); T.Globals.player.invuln = true; const p = T.Globals.goldenPath; p.slice(1).forEach(T.go); });
    const seen = [];
    for (let i = 0; i < 9; i++) {
        const live = () => page.evaluate(() => T.Globals.enemies.filter(e => e.type === 'boss' && !e.isDead).map(e => e.templateId));
        await expect.poll(async () => (await live()).length, { timeout: 8000 }).toBe(1);
        seen.push((await live())[0]);
        expect(await page.evaluate(() => ({ cursed: T.Globals.bossKilled, portal: T.Globals.portal.active }))).toEqual({ cursed: false, portal: false });
        await page.evaluate(() => T.Globals.enemies.forEach(e => { e.frozen = false; e.hp = 0; }));
        await expect.poll(async () => (await live()).includes(seen[i])).toBe(false);
    }
    expect(seen).toEqual(['boss2', 'boss3', 'boss4', 'boss5', 'boss6', 'halosnr', 'twister', 'boss8', 'boss11']);
    // The ghost comes to mock you, and the portal waits for the switch (RushFinale.js)
    await expect.poll(() => page.evaluate(() => [T.Globals.bossKilled, T.Globals.portal.active, T.Globals.roomData._finale?.stage, T.Globals.roomData.nextLevel]), { timeout: 8000 }).toEqual([true, false, 'taunt', 'json/levels/10.json']);
    await page.evaluate(() => { const g = T.Globals.enemies.find(e => e.type === 'ghost' && e.finale); g.damage = 0; g.spawnTime -= g.cycle + 1; }); // (her second cycle, hurried along)
    await page.waitForFunction(() => T.Globals.roomData._finale.armed);
    await page.evaluate(() => { const s = T.Globals.switches.find(s => s.action === 'lock'); Object.assign(T.Globals.player, { x: s.x, y: s.y }); });
    await expect.poll(() => page.evaluate(() => T.Globals.portal.active)).toBe(true);
    expect(errors).toEqual([]);
});

async function toTransformer(page) {
    await page.evaluate(() => {
        T.safe(); T.Globals.player.invuln = true;
        T.Globals.goldenPath.slice(1).forEach(T.go);
        Object.assign(T.Globals.player, { x: 60, y: 540 });
    });
    await page.waitForFunction(() => T.Globals.enemies.some(e => e.templateId === 'boss10' && !e.frozen), null, { timeout: 8000 });
}

test('the Transformer: shielded until its limbs are off, then it changes and charges; beating it ends the game', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await openGame(page);
    await playLevel(page, 10);
    await tools(page);
    await toTransformer(page);
    const start = await page.evaluate(() => ({ parts: T.Globals.enemies.filter(e => e.partOf).map(e => `${e.part} ${e.shape}`), kills: T.Globals.killEnemyCount }));
    expect(start.parts).toEqual(['head circle', 'arm rectangle', 'arm rectangle', 'leg rectangle', 'leg rectangle']);

    // Bullets at the body do nothing yet
    const shootCore = () => page.evaluate(() => { const c = T.Globals.enemies.find(e => e.templateId === 'boss10'); T.Globals.bullets.push({ x: c.x, y: c.y, vx: 0, vy: 0, size: 5, damage: 5, life: 10, ownerType: 'player' }); return c.hp; });
    const coreHp = () => page.evaluate(() => T.Globals.enemies.find(e => e.templateId === 'boss10')?.hp);
    await page.waitForFunction(() => Date.now() > T.Globals.bossIntroEndTime);
    const full = await shootCore();
    await page.waitForTimeout(200);
    expect(await coreHp()).toBe(full);
    expect(await page.evaluate(() => T.Globals.portal.active)).toBe(false);

    await page.evaluate(() => T.Globals.enemies.filter(e => e.partOf).forEach(e => { e.hp = 0; }));
    await page.waitForFunction(() => T.Globals.enemies.find(e => e.templateId === 'boss10')?.charge);
    expect(await page.evaluate(() => { const c = T.Globals.enemies.find(e => e.templateId === 'boss10'); return [c.shape, !!c.indestructible, T.Globals.portal.active]; })).toEqual(['diamond', false, false]);
    await shootCore();
    await expect.poll(coreHp).toBeLessThan(full);
    await page.waitForFunction(() => T.Globals.enemies.find(e => e.templateId === 'boss10')?.charge?.step === 'dash', null, { timeout: 5000 });
    expect(await page.evaluate(() => T.Globals.killEnemyCount)).toBe(start.kills); // limbs aren't kills

    await page.evaluate(() => T.Globals.enemies.forEach(e => { e.hp = 0; }));
    await expect.poll(() => page.evaluate(() => T.Globals.portal.active)).toBe(true);
    const beaten = await page.evaluate(() => T.Globals.gameBeatCount);
    await page.evaluate(async () => { T.Globals.groundItems = []; (await import('/assets/js/modules/Entities.js')).handleLevelComplete(); });
    await expect(page.locator('#unlock-overlay')).toContainText('Permanence Mode');
    await page.locator('#unlock-ok-btn').click();
    for (let i = 0; i < 5 && !(await page.locator('#credits-overlay').isVisible()); i++) { await page.waitForTimeout(300); await page.locator('#unlock-ok-btn').click({ timeout: 500 }).catch(() => {}); }
    await expect(page.locator('#credits-overlay')).toContainText('THE END');
    expect(await page.evaluate(() => [T.Globals.gameBeatCount, JSON.parse(localStorage.game_unlocked_ids).includes('game/modes/permanence')])).toEqual([beaten + 1, true]);
    expect(errors).toEqual([]);
});

test('the levels lead from 4 to the last, with an ordinary level between the special ones, and only the last boss ends the game', () => {
    const read = p => JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8'));
    let file = 'json/levels/4.json';
    const seen = [];
    for (let i = 0; i < 20; i++) {
        seen.push(file.match(/\d+/)[0]);
        const boss = read(read(file).bossRoom);
        if (boss.completedItMate) break;
        file = boss.nextLevel;
    }
    // (the files keep their numbers, so saves still work: 11 to 13 are the new levels between the special ones)
    expect(seen).toEqual(['4', '5', '6', '11', '7', '12', '8', '13', '9', '10']);
    expect(read('json/game.json').levelCount).toBe(13);
});

test('Permanence Mode: locked at first, makes enemies tougher, sells gun modifiers, and comes off again', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const r = await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Permanence.js');
        const Per = await import('/assets/js/modules/Persistence.js');
        const S = await import('/assets/js/modules/Switches.js');
        const { Globals } = T, out = {};
        const grunt = () => { Globals.enemies = []; Globals.bossKilled = false; const l = T.E.spawnGroup({ type: 'grunt', count: 1, shape: 'circle', variant: 'medium' }, 0); T.E.finishSpawn(l); return [l[0].hp, l[0].damage]; };
        P.togglePermanence();
        out.locked = P.permanenceOn();
        const base = grunt();
        Per.addUnlockedId('permanence');
        out.off = P.permanenceOn();
        P.togglePermanence();
        out.on = P.permanenceOn();
        const tough = grunt();
        out.times = [tough[0] / base[0], tough[1] / base[1]];

        Globals.gun = await Per.fetchItemConfig('gun', 'peashooter');
        const bullet = Globals.gun.Bullet;
        out.before = bullet.homing;
        Per.saveUpgrades([{ type: 'gun', attr: 'homing', value: true }, { type: 'gun', attr: 'Explode.active', value: true }]);
        P.addGunUpgrades(Globals.gun);
        out.bought = [bullet.homing, bullet.Explode.active, bullet.pierce];
        Per.saveLoadout();
        const saved = Per.loadLoadout().gun;
        out.saved = [saved.Bullet.homing, saved.Bullet.Explode.active];
        Per.applyLoadout({ gun: saved });
        out.reloaded = Globals.gun.Bullet.homing;
        P.togglePermanence();
        Per.applyLoadout({ gun: Per.loadLoadout().gun });
        out.offAgain = [Globals.gun.Bullet.homing, Globals.gun.Bullet.Explode.active];
        return out;
    });
    expect(r).toEqual({ locked: false, off: false, on: true, times: [1.5, 1.5], before: false, bought: [true, true, false], saved: [false, false], reloaded: true, offAgain: [false, false] });
    expect(errors).toEqual([]);
});

test('the welcome screen switches Permanence Mode once it is unlocked', async ({ page }) => {
    await openGame(page);
    await page.evaluate(() => { localStorage.setItem('game_unlocked_ids', JSON.stringify(['welcome'])); localStorage.setItem('game_unlocks', JSON.stringify({ 'game.json': { showWelcome: true, startLevel: 'json/levels/4.json' } })); });
    const toggle = page.locator('#permanence-toggle');
    await page.reload();
    await expect(page.locator('#welcome')).toContainText(/VERTEX\s*VOID/);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState)).toBe(0);
    await expect(toggle).toHaveCount(0);
    await page.evaluate(async () => { localStorage.setItem('game_unlocked_ids', JSON.stringify(['welcome', 'permanence'])); (await import('/assets/js/modules/UI.js')).updateWelcomeScreen(); });
    await expect(toggle).toContainText('OFF');
    await page.keyboard.press('5');
    await expect(toggle).toContainText('ON');
    await expect(page.locator('#welcome')).toBeVisible(); // and the game hasn't started
    await page.keyboard.press('5');
    await expect(toggle).toContainText('OFF');
});

test('the upgrade room only sells gun modifiers in Permanence Mode', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const r = await page.evaluate(async () => {
        const S = await import('/assets/js/modules/Switches.js');
        const { Globals } = T;
        Globals.roomData = await (await fetch('/json/rooms/special/upgrade/room.json')).json();
        const spawn = () => { Globals.switches = []; S.spawnSwitches(Globals.roomData); return Globals.switches.map(s => s.name); };
        const off = spawn();
        localStorage.setItem('game_unlocked_ids', JSON.stringify(['permanence'])); localStorage.setItem('permanence_mode', 'true');
        const on = spawn();
        // Buy homing
        const s = Globals.switches.find(s => s.name === 'Homing Bullets');
        Globals.canvas.width = 800; Globals.canvas.height = 600;
        s.amountSpent = 999; Globals.player.inventory.redShards = 50;
        Globals.gun = await (await fetch('/json/rewards/items/guns/player/peashooter.json')).json();
        Object.assign(Globals.player, { x: s.x, y: s.y });
        Globals.spaceHeld = false; S.updateSwitches();
        Globals.spaceHeld = true; S.updateSwitches(); Globals.spaceHeld = false;
        const before = !!Globals.gun.Bullet.homing;
        // It spawns for you to pick up, and works once you do
        const token = Globals.groundItems.find(i => i.data?.type === 'upgrade');
        await (await import('/assets/js/modules/Pickups.js')).pickupItem(token, 0);
        return { extra: on.filter(n => !off.includes(n)), before, homing: Globals.gun.Bullet.homing, left: Globals.player.inventory.redShards };
    });
    expect(r).toEqual({ extra: ['Homing Bullets', 'Pierce Bullets', 'Bounce Bullets', 'Explode Bullets'], before: false, homing: true, left: 49 });
});

test('the narrator speaks at the start and end of a level, and you answer', async ({ page }) => {
    const errors = await openGame(page);
    const voice = page.locator('#narrator');
    await expect(voice).toHaveText('a door that waits is still a door. go through.', { timeout: 15000 });
    await playLevel(page, 7);
    await expect(voice).toHaveText("she's awake.", { timeout: 10000 });
    await page.evaluate(async () => {
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.LEVEL_COMPLETE, {});
    });
    await expect(voice).toHaveText("run. or don't. i was always... she was always patient.");
    await page.evaluate(async () => {
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.PLAYER_DIED);
    });
    await expect(voice).toHaveText('not yet.');
    await expect(voice).toBeHidden({ timeout: 5000 });
    expect(errors).toEqual([]);
});

test('a level intro plays once a run: a restart is quiet, a new run hears it again', async ({ page }) => {
    const errors = await openGame(page);
    const voice = page.locator('#narrator');
    const hush = () => page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush());
    await expect(voice).toBeVisible({ timeout: 10000 }); // Level 0's intro has begun
    await hush();
    await playLevel(page, 7);
    await expect(voice).toHaveText("she's awake.", { timeout: 10000 });
    await hush();
    await playLevel(page, 7); // same run, again
    await page.waitForTimeout(1500);
    await expect(voice).toBeHidden();
    await page.evaluate(async () => { const { emit, EVENTS } = await import('/assets/js/modules/Events.js'); emit(EVENTS.NEW_RUN, {}); });
    await playLevel(page, 7);
    await expect(voice).toHaveText("she's awake.", { timeout: 10000 });
    expect(errors).toEqual([]);
});

test('the Keeper answers you back, THWACKs or KWATZes before advice, and talks about the boss', async ({ page }) => {
    const errors = await openGame(page);
    const voice = page.locator('#narrator');
    await playLevel(page, 4);
    await page.evaluate(async () => {
        (await import('/assets/js/modules/Narrator.js')).hush(); // skip the level intro
        window.heard = '';
        new MutationObserver(() => { window.heard += document.getElementById('narrator').textContent + '\n'; }).observe(document.getElementById('narrator'), { childList: true, characterData: true, subtree: true });
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.ENEMY_KILLED, {});
    });
    // Your lines show under you, the Keeper's in the middle: his answers come in between
    await expect(voice).toHaveText('nothing changes.', { timeout: 30000 });
    const heard = await page.evaluate(() => window.heard);
    expect(heard).toContain('which are you?');
    expect(heard).toContain('the silence will go on talking.');

    await playLevel(page, 5);
    await page.evaluate(async () => {
        const N = await import('/assets/js/modules/Narrator.js');
        N.hush();
        N.say([{ keeper: 'THWACK! listen.' }]);
    });
    await expect(voice).toHaveClass(/thwack/);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).say([{ keeper: 'quiet now.' }]));
    await expect(voice).not.toHaveClass(/thwack/, { timeout: 10000 });
    // Ummon's own word lands the same way, and so does a slap in the middle of a line
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).say([{ keeper: 'KWATZ! look.' }]));
    await expect(voice).toHaveClass(/thwack/, { timeout: 10000 });
    await page.evaluate(async () => { const N = await import('/assets/js/modules/Narrator.js'); N.hush(); N.say([{ keeper: 'still lost? THWACK! here.' }]); });
    await expect(voice).toHaveClass(/thwack/);
    // Both words turn up in the Keeper's lines
    const all = await page.evaluate(async () => JSON.stringify(await Promise.all(['/json/narration/events.json', ...Array.from({ length: 11 }, (_, i) => `/json/levels/${i}.json`)].map(u => fetch(u).then(r => r.json())))));
    expect(all).toContain('THWACK!');
    expect(all).toContain('KWATZ!');

    // The brother's room: the Keeper says why he is angry
    await playLevel(page, 3);
    await page.evaluate(async () => {
        (await import('/assets/js/modules/Narrator.js')).hush();
        const { Globals: G } = await import('/assets/js/modules/Globals.js'), R = await import('/assets/js/modules/Rooms.js');
        G.player.invuln = true;
        G.goldenPath.slice(1).forEach(to => { const [x, y] = to.split(',').map(Number); R.changeRoom(x - G.player.roomX, y - G.player.roomY); });
    });
    await expect(voice).toContainText('you took his brother', { timeout: 15000 });
    expect(errors).toEqual([]);
});

test('every level has narration, and every event line has text', () => {
    const fs = require('fs'), path = require('path');
    const read = p => JSON.parse(fs.readFileSync(path.join(__dirname, '..', p), 'utf8'));
    for (let i = 0; i <= 13; i++) {
        const n = read(`json/levels/${i}.json`).narration;
        expect(n.intro.length && n.outro.length, `level ${i}`).toBeTruthy();
    }
    const { death, ...events } = read('json/narration/events.json');
    expect(death.every(l => typeof l === 'string')).toBe(true);
    // A list of lines, or (stuck / gift) a list of exchanges said in turn
    const { dejaVu, ...rest } = events;
    Object.entries(rest).forEach(([k, list]) => expect(list.flat().every(l => l.keeper || l.you), k).toBe(true));
    // deja vu: your line, then one of his answers
    expect(typeof dejaVu.you === 'string' && dejaVu.keeper.length > 0 && dejaVu.keeper.every(l => typeof l === 'string' && l)).toBe(true);
});

test('maze: no mix of wrong and right doors reaches the boss without the perfect path', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    await tools(page);
    const r = await page.evaluate(() => {
        const { Globals } = T;
        T.safe();
        // Wander at random for a long time
        let imperfect = 0, lost = 0, inOrder = 0; // inOrder: how far along the path, tracked here
        for (let i = 0; i < 4000; i++) {
            const [x, y] = T.here().split(',').map(Number);
            const near = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([a, b]) => `${x + a},${y + b}`).filter(c => Globals.levelMap[c]);
            const from = T.here();
            T.go(near[Math.floor(Math.random() * near.length)]);
            const now = T.here(), step = Globals.goldenPath.indexOf(now);
            if (now === '0,0') { if (inOrder && from !== Globals.goldenPath[1]) lost++; inOrder = 0; }
            else if (step === inOrder + 1) inOrder = step;
            else if (step > inOrder + 1) imperfect++; // skipped some of it
        }
        return { imperfect, lost: lost > 0 };
    });
    expect(r).toEqual({ imperfect: 0, lost: true });
});

test('enemy names only show once they are unlocked', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const names = (unlocked) => page.evaluate((unlocked) => {
        const { Globals } = T, drawn = [];
        Globals.gameData.showEnemyName = unlocked;
        Globals.enemies = [];
        T.E.finishSpawn(T.E.spawnGroup({ type: 'grunt', count: 1, x: 200, y: 200 }, 0));
        Globals.enemies[0].lore = { displayName: 'Bob' };
        const ctx = Globals.ctx, fill = ctx.fillText;
        ctx.fillText = function (t, ...a) { drawn.push(t); return fill.call(this, t, ...a); };
        T.E.drawEnemies();
        ctx.fillText = fill;
        return drawn.includes('Bob');
    }, unlocked);
    expect(await page.evaluate(() => T.Globals.gameData.showEnemyName)).toBe(false); // a new game
    expect(await names(false)).toBe(false);
    expect(await names(true)).toBe(true);
});

test('ghost chase: you can walk back out of a room with enemies and the ghost in it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 7);
    await tools(page);
    for (const [from, to] of [[2, 1], [1, 2], [2, 3]]) {
        await page.evaluate((from) => {
            T.safe(); T.Globals.player.invuln = true;
            if (T.here() === '0,0') [1, 2].forEach(n => T.go(T.Globals.goldenPath[n]));
            T.Globals.enemies.forEach(e => { e.hp = 1e6; e.speed = 0; });
        }, from);
        await page.waitForFunction(() => T.Globals.enemies.some(e => e.type === 'ghost'), null, { timeout: 6000 });
        const key = await page.evaluate(([from, to]) => {
            const { Globals } = T, p = Globals.goldenPath, [dx, dy] = T.step(p[from], p[to]);
            const w = Globals.canvas.width, h = Globals.canvas.height;
            Object.assign(Globals.player, { x: dx ? (dx > 0 ? w - 60 : 60) : w / 2, y: dy ? (dy > 0 ? h - 60 : 60) : h / 2 });
            return dx > 0 ? 'd' : dx < 0 ? 'a' : dy > 0 ? 's' : 'w';
        }, [from, to]);
        await page.keyboard.down(key);
        await expect.poll(() => page.evaluate(() => T.here()), { timeout: 3000 }).toBe(await page.evaluate(to => T.Globals.goldenPath[to], to));
        await page.keyboard.up(key);
    }
});

// Draw one enemy and count the darker pixels of its 3D sides
const sides = page => page.evaluate(() => {
    const { Globals } = T, c = Globals.ctx;
    Globals.enemies = [];
    T.E.finishSpawn(T.E.spawnGroup({ type: 'grunt', count: 1, x: 200, y: 200 }, 0));
    Object.assign(Globals.enemies[0], { x: 200, y: 200, size: 25, shape: 'square', color: '#ff0000', frozen: false, invulnerable: false, hitTimer: 0 });
    c.fillStyle = '#000';
    c.fillRect(0, 0, Globals.canvas.width, Globals.canvas.height);
    T.E.drawEnemies();
    const [r, g, b] = c.getImageData(231, 210, 1, 1).data; // just outside the square, where the side is
    return r > 80 && r < 220 && !g && !b; // a darker red (shaded: darker further down)
});

for (const [what, pick] of [
    ['the boss drop', { type: 'unlock', name: '3D Glasses', unlockId: 'modifiers/player/add3dglasses', file: 'unlocks' }],
    ['the item', { file: 'items' }],
]) {
    test(`3D glasses: ${what} turns the enemies 3D straight away`, async ({ page }) => {
        await openGame(page);
        await playLevel(page, 5);
        await tools(page);
        expect(await sides(page)).toBe(false);
        await page.evaluate(async ({ file, ...data }) => {
            const { Globals } = T;
            const json = await (await fetch(`/json/rewards/${file}/modifiers/player/add3dglasses.json`)).json();
            const item = { x: Globals.player.x, y: Globals.player.y, data: file === 'unlocks' ? { ...data, details: json } : json };
            Globals.groundItems.push(item);
            await (await import('/assets/js/modules/Pickups.js')).pickupItem(item, 'You');
        }, pick);
        expect(await sides(page)).toBe(true);
    });
}

for (const how of ['restartGame', 'newRun']) {
    test(`${how}: what you picked up is gone, the persistent unlocks and upgrades stay`, async ({ page }) => {
        await openGame(page);
        await playLevel(page, 5);
        await tools(page);
        const settle = () => page.waitForFunction(() => !T.Globals.isInitializing && !T.Globals.isGameStarting && T.Globals.gameState === 1);
        const state = () => page.evaluate(async () => {
            const { Globals } = T, p = Globals.player, { gunId } = await import('/assets/js/modules/Persistence.js');
            return { gun: gunId(), glasses: !!p['3dglasses'], shield: p.shield.active, maxHp: p.maxHp, homing: !!Globals.gun.Bullet?.homing, map: Globals.gameData.showMinimap };
        });
        // Start with one upgrade bought for good (and the intros beaten: a new run starts at level 4)
        await page.evaluate(async () => {
            localStorage.setItem('game_upgrades', JSON.stringify([{ type: 'player', attr: 'maxHp', value: 2 }]));
            const u = JSON.parse(localStorage.getItem('game_unlocks') || '{}');
            u['game.json'] = { ...(u['game.json'] || {}), startLevel: 'json/levels/4.json' };
            localStorage.setItem('game_unlocks', JSON.stringify(u));
            await T.Globals.restartGame(false);
        });
        await settle();
        const before = await state();
        await page.evaluate(async () => {
            const P = await import('/assets/js/modules/Pickups.js');
            for (const id of ['guns/player/2way', 'modifiers/player/add3dglasses', 'modifiers/player/shield', 'modifiers/player/addMaxhp', 'modifiers/bullets/homing', 'game/visual/minimap']) {
                const details = await (await fetch(`/json/rewards/unlocks/${id}.json`)).json();
                await P.pickupItem({ x: 300, y: 300, data: { type: 'unlock', name: details.name, details, unlockId: id } }, 'You');
            }
        });
        expect(await state()).toEqual({ gun: '2way', glasses: true, shield: true, maxHp: before.maxHp + 1, homing: true, map: true });
        expect(await sides(page)).toBe(true);
        await page.evaluate(how => T.Globals[how](), how);
        await settle();
        // (a new run at level 4 isn't handed the gun: the Keeper puts it on the floor, to take or leave)
        expect(await state()).toEqual({ ...before, map: true, ...(how === 'newRun' ? { gun: null } : {}) });
        if (how === 'newRun') await expect.poll(() => page.evaluate(() => T.Globals.groundItems.filter(i => i.offered).length)).toBe(2);
        expect(before).toMatchObject({ gun: 'peashooter', glasses: false, shield: false, homing: false });
        expect(before.maxHp).toBe(12); // 10, and the upgrade
        expect(await sides(page)).toBe(false);
    });
}

test('god mode and 3D glasses stay on through a portal', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    await page.evaluate(() => { T.Globals.player['3dglasses'] = true; });
    await page.keyboard.press('Backquote'); // the debug tools are hidden until you ask for them
    await page.getByText('GOD MODE (OFF)').click();
    await page.evaluate(() => T.Globals.loadRoom(true, 'json/levels/6.json', true));
    await page.waitForFunction(() => T.Globals.gameData.name === '7-4' && !T.Globals.isInitializing && !T.Globals.isGameStarting && T.Globals.gameState === 1);
    await expect(page.getByText('GOD MODE (ON)')).toBeVisible();
    expect(await page.evaluate(async () => {
        const { takeDamage } = await import('/assets/js/modules/Entities.js'), p = T.Globals.player, hp = p.hp;
        Object.assign(p, { invuln: false, invulnUntil: 0 });
        takeDamage(1);
        return [p.hp === hp, p['3dglasses']];
    })).toEqual([true, true]);
});

// Shut the way on from the start room, then see what the Keeper leaves
for (const [what, shut, kind, gift] of [
    ['a key door', { locked: 1 }, 'key', 'addkey'],
    ['a hidden door', { hidden: true }, 'bomb', 'bomb'],
]) {
    test(`stuck behind ${what}: the Keeper leaves one ${kind}, and only when you need it`, async ({ page }) => {
        await openGame(page);
        await playLevel(page, 5);
        await tools(page);
        await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush()); // skip the level intros
        const gifts = () => page.evaluate(g => T.Globals.groundItems.filter(i => (i.data.location || '').includes(g)).length, gift);
        await page.evaluate(() => { T.Globals.groundItems = []; T.Globals.player.inventory.keys = T.Globals.player.inventory.bombs = 0; });
        const enter = () => page.evaluate(async () => (await import('/assets/js/modules/Events.js')).emit('roomEntered', {}));
        await enter();
        await page.waitForTimeout(900);
        expect(await gifts()).toBe(0); // not stuck
        await page.evaluate(shut => { for (const d of Object.values(T.Globals.roomData.doors)) if (d.active) Object.assign(d, { locked: 0, hidden: false, unbombable: false }, shut); }, shut);
        await enter();
        await expect(page.locator('#narrator')).toContainText(kind === 'key' ? 'how fitting' : 'nowhere left', { timeout: 5000 }); // he laughs first
        expect(await gifts()).toBe(0);
        await expect.poll(gifts, { timeout: 10000 }).toBe(1); // then leaves it
        await expect(page.locator('#narrator')).toContainText('a gift', { timeout: 20000 });
        await enter();
        await page.waitForTimeout(900);
        expect(await gifts()).toBe(1); // the first one is still there
    });
}

test('stuck without leaving the room (your last bomb on the wrong wall): the Keeper still notices and helps', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush());
    await page.evaluate(() => {
        T.Globals.groundItems = []; T.Globals.player.inventory.keys = T.Globals.player.inventory.bombs = 0;
        T.Globals.roomData.cleared = true;
        for (const d of Object.values(T.Globals.roomData.doors)) if (d.active) Object.assign(d, { locked: 0, hidden: true, unbombable: false });
    }); // no room change, no event: only his looking about finds it
    await expect.poll(() => page.evaluate(() => T.Globals.groundItems.filter(i => /bomb/.test(i.data.location || '')).length), { timeout: 15000 }).toBe(1);
});

test('the Keeper gives four times a level, says the fourth is the last, then leaves you to your fate', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const r = await page.evaluate(async () => {
        const { on, emit, EVENTS } = await import('/assets/js/modules/Events.js');
        const got = []; on(EVENTS.GIFT, e => got.push(e.last));
        const { Globals } = T;
        Globals.player.inventory.keys = Globals.player.inventory.bombs = 0;
        Globals.roomData.cleared = true;
        for (const d of Object.values(Globals.roomData.doors)) if (d.active) Object.assign(d, { locked: 0, hidden: true, unbombable: false });
        // Each one wasted: thrown away
        for (let i = 0; i < 6; i++) {
            Globals.groundItems = [];
            emit(EVENTS.ROOM_ENTERED, {});
            const t = Date.now();
            while (Date.now() - t < 6000 && Globals.groundItems.length === 0) await new Promise(r => setTimeout(r, 100));
            if (!Globals.groundItems.length) break;
        }
        return got;
    });
    expect(r).toEqual([false, false, false, true]);
    // What he says with the last one
    await page.evaluate(async () => {
        (await import('/assets/js/modules/Narrator.js')).hush();
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.GIFT, { kind: 'bomb', last: true });
    });
    await expect(page.locator('#narrator')).toContainText('your fate', { timeout: 15000 });
});

test('trying key doors three times without a key earns one key a level', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const keys = await page.evaluate(async () => {
        const { emit } = await import('/assets/js/modules/Events.js'), count = [];
        const { Globals } = T, real = Date.now;
        Globals.groundItems = [];
        let ahead = 0;
        Date.now = () => real() + ahead;
        for (let i = 0; i < 7; i++) {
            ahead += 3000;
            for (let f = 0; f < 20; f++) emit('keyNeeded'); // held against the door
            await new Promise(r => setTimeout(r, 200));
            count.push(Globals.groundItems.filter(i => i.data.location?.includes('addkey')).length);
        }
        Date.now = real;
        return count;
    });
    expect(keys).toEqual([0, 0, 1, 1, 1, 1, 1]);
});

test('the way to the last room never needs a key or a bomb', async ({ page }) => {
    test.setTimeout(60000);
    await openGame(page);
    for (const level of [4, 5, 6, 7, 8, 10]) {
        await loadLevel(page, level);
        expect(await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js'), { generateLevel } = await import('/assets/js/modules/Level.js');
            const { stuckWithout } = await import('/assets/js/modules/Gift.js');
            const rooms = Globals.gameData.NoRooms, bad = [];
            Object.assign(Globals.player, { roomX: 0, roomY: 0 });
            Globals.visitedRooms = {};
            Globals.player.inventory.keys = Globals.player.inventory.bombs = 0;
            Globals.groundItems = [];
            for (const seed of [973825, ...Array(300).keys()]) {
                Globals.setSeed(seed);
                generateLevel(rooms);
                if (stuckWithout()) bad.push(seed);
            }
            return bad;
        }), `level ${level}`).toEqual([]);
    }
});

test('reloading the page takes your gun and bomb, and keeps red shards, unlocks and upgrades', async ({ page }) => {
    await openGame(page);
    const look = () => page.evaluate(async () => {
        const S = await import('/assets/js/modules/Persistence.js'), { Globals } = await import('/assets/js/modules/Globals.js');
        return { gun: S.gunId(), homing: !!Globals.gun.Bullet?.homing, bomb: S.bombId(), red: Globals.player.redShards, ids: S.getUnlockedIds(), upgrades: localStorage.getItem('game_upgrades') };
    });
    const fresh = await look();
    await page.evaluate(async () => {
        const S = await import('/assets/js/modules/Persistence.js');
        const gun = await S.fetchItemConfig('gun', '360');
        gun.Bullet.homing = true;
        S.applyLoadout({ gun, bomb: await S.fetchItemConfig('bomb', 'normal') });
        S.saveLoadout();
        localStorage.setItem('currency_red', '42');
        localStorage.setItem('game_unlocked_ids', JSON.stringify(['game/visual/minimap']));
        localStorage.setItem('game_upgrades', JSON.stringify([{ type: 'player', attr: 'maxHp', value: 2 }]));
    });
    expect(await look()).toMatchObject({ gun: '360', homing: true, bomb: 'normal' });
    await page.reload();
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return !Globals.isInitializing && !!Globals.gameData?.name; });
    expect(await look()).toEqual({ ...fresh, red: 42, ids: ['game/visual/minimap'], upgrades: JSON.stringify([{ type: 'player', attr: 'maxHp', value: 2 }]) });
});

test('maze: gold rooms only open onto the one before and the one after', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 6);
    await tools(page);
    const r = await page.evaluate(() => {
        const { Globals } = T, D = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }, bad = [];
        let touching = 0;
        for (let s = 0; s < 200; s++) {
            T.L.generateLevel(15);
            const path = Globals.goldenPath;
            path.forEach((c, i) => Object.entries(D).forEach(([side, [dx, dy]]) => {
                const [x, y] = c.split(',').map(Number), step = path.indexOf(`${x + dx},${y + dy}`);
                if (step === -1) return;
                const door = Globals.levelMap[c].roomData.doors[side], next = Math.abs(step - i) === 1;
                if (!next) touching++;
                if (next ? !door.active || door.hidden || door.locked : door.active || !door.unbombable) bad.push(`${s} ${c} ${side}`);
            }));
        }
        return { bad, touching: touching > 0 };
    });
    expect(r).toEqual({ bad: [], touching: true });
});

test('a reload with a later start level unlocked gives the basic gun, not the one you had', async ({ page }) => {
    await openGame(page);
    await page.evaluate(async () => {
        const S = await import('/assets/js/modules/Persistence.js');
        S.applyLoadout({ gun: await S.fetchItemConfig('gun', '2way'), bomb: null });
        S.saveLoadout();
        localStorage.setItem('game_unlocks', JSON.stringify({ 'game.json': { startLevel: 'json/levels/4.json' } }));
    });
    await page.reload();
    const gun = () => page.evaluate(async () => {
        const S = await import('/assets/js/modules/Persistence.js'), { Globals } = await import('/assets/js/modules/Globals.js');
        return [Globals.gameData?.name, S.gunId(), S.bombId()];
    });
    await expect.poll(gun).toEqual(['Level 4', 'peashooter', 'normal']);
});

test('the letter on a pickup stays small, whatever text was drawn before it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const fonts = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js'), { drawItems } = await import('/assets/js/modules/Pickups.js');
        const ctx = Globals.ctx, fill = ctx.fillText, fonts = {};
        Globals.groundItems = ['unlock', 'gun'].map((type, i) => ({ x: 200 + i * 100, y: 200, data: { type, name: '5 Keys' } }));
        ctx.font = 'bold 120px monospace';
        ctx.fillText = function (t, ...a) { fonts[t] = ctx.font; return fill.call(this, t, ...a); };
        drawItems();
        ctx.fillText = fill;
        return [fonts.U, fonts.G];
    });
    expect(fonts).toEqual(['10px monospace', '10px monospace']);
});

test('maze: a wrong door turns that room red on the minimap, and beaten rooms fill up again with open doors', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 6);
    await tools(page);
    const r = await page.evaluate(async () => {
        T.safe();
        const { isWrongTurn } = await import('/assets/js/modules/Maze.js'), { drawMinimap } = await import('/assets/js/modules/UI.js');
        const { Globals } = T, path = Globals.goldenPath, out = {};
        Globals.player.invuln = true;
        Globals.wrongTurns = 9; // the minimap is there
        // The colour of a room on the minimap
        const colour = (c) => {
            const ctx = Globals.mctx, real = ctx.fillRect, [dx, dy] = T.step(T.here(), c);
            let found = null;
            ctx.fillRect = function (x, y, w, h) { if (w === 12 && x === dx * 14 - 6 && y === dy * 14 - 6) found = ctx.fillStyle; return real.call(this, x, y, w, h); };
            drawMinimap();
            ctx.fillRect = real;
            return found;
        };
        const beat = () => { Globals.enemies = []; Globals.roomData.cleared = true; };
        const near = c => { const [x, y] = c.split(',').map(Number); return [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([a, b]) => `${x + a},${y + b}`).filter(n => Globals.levelMap[n]); };
        // A side room next to the path, reached by walking it
        const fights = c => (Globals.levelMap[c].roomData.enemies || []).length > 0;
        let wrong, i = 0;
        while (!wrong && i + 1 < path.length - 1) { T.go(path[++i]); beat(); if (path.slice(1, i + 1).some(fights)) wrong = near(path[i]).find(n => isWrongTurn(path[i], n)); }
        out.before = colour(wrong);
        T.go(wrong);
        out.home = T.here();
        // Walk the same way again
        const rooms = path.slice(1, i + 1).map(c => {
            T.go(c);
            return { fights: fights(c), enemies: Globals.enemies.length, locked: T.R.isRoomLocked(), colour: c };
        });
        out.refilled = rooms.filter(r => r.fights).every(r => r.enemies > 0);
        out.any = rooms.some(r => r.enemies > 0);
        out.open = rooms.every(r => !r.locked);
        out.red = colour(wrong);
        out.trail = i > 1 ? colour(path[i - 1]) : '#ffd700';
        // Beating one again rolls its rewards again (every chance comes up here), and it is beaten for good
        Globals.groundItems = [];
        Globals.enemies.forEach(e => { e.isDead = true; });
        Globals.roomFreezeUntil = 0;
        const realRandom = Math.random; Math.random = () => 0;
        T.R.updateRoomLock();
        Math.random = realRandom;
        out.paid = Globals.groundItems.length > 0;
        out.beaten = Globals.roomData.cleared && !Globals.roomData.refilled;
        // The next room has not been beaten, so it still locks
        const next = path[i + 1];
        T.go(next);
        out.nextLocks = !fights(next) || T.R.isRoomLocked();
        return out;
    });
    expect(r).toEqual({ before: null, home: '0,0', refilled: true, any: true, open: true, red: '#e74c3c', trail: '#ffd700', paid: true, beaten: true, nextLocks: true });
    expect(errors).toEqual([]);
});

for (const [level, what] of [[6, 'a refilled maze room'], [5, 'a door bombed open mid-fight']]) test(`${what}: you can walk out with the enemies still alive`, async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, level);
    await tools(page);
    await page.evaluate(() => {
        T.safe();
        const { Globals } = T;
        Globals.player.invuln = true;
        // The first room on the path with enemies, and no twist to get in the way
        const path = Globals.goldenPath;
        const i = path.findIndex((c, n) => n > 0 && n < path.length - 1 && (Globals.levelMap[c].roomData.enemies || []).length);
        path.forEach(c => { delete Globals.levelMap[c].roomData.modifier; Globals.levelMap[c].roomData.obstacles = []; });
        path.slice(1, i).forEach(T.go);
        if (Globals.gameData.type === 'maze') Object.assign(Globals.levelMap[path[i]].roomData, { refilled: true, cleared: true });
        T.go(path[i]);
        // Back through the door we came in by
        const [dx, dy] = T.step(path[i], path[i - 1]);
        const door = Globals.roomData.doors[dx < 0 ? 'left' : dx > 0 ? 'right' : dy < 0 ? 'top' : 'bottom'];
        door.locked = 0;
        if (Globals.gameData.type !== 'maze') door.forcedOpen = true; // what a bomb does to a red door
        window.walk = { from: path[i], to: path[i - 1], key: dx < 0 ? 'a' : dx > 0 ? 'd' : dy < 0 ? 'w' : 's' };
        const { width: w, height: h } = Globals.canvas;
        Object.assign(Globals.player, { x: dx ? w / 2 + dx * (w / 2 - 60) : door.x ?? w / 2, y: dy ? h / 2 + dy * (h / 2 - 60) : door.y ?? h / 2 });
    });
    const { from, to, key } = await page.evaluate(() => window.walk);
    expect(await page.evaluate(() => [T.here(), T.Globals.enemies.some(e => !e.isDead)])).toEqual([from, true]);
    await page.keyboard.down(key);
    await page.waitForFunction(f => T.here() !== f, from, { timeout: 8000 });
    await page.keyboard.up(key);
    expect(await page.evaluate(() => T.here())).toBe(to);
    expect(errors).toEqual([]);
});

test('maze: no minimap until the fifth wrong door, then the Keeper hands it over', async ({ page }) => {
    await openGame(page);
    await page.evaluate(() => localStorage.setItem('game_unlocks', JSON.stringify({ 'game.json': { showMinimap: true } }))); // even if you own it
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['music']))); // so the Keeper has less to say
    await playLevel(page, 5);
    await expect(page.locator('#minimapCanvas')).toBeVisible();
    await playLevel(page, 6);
    await tools(page);
    const map = page.locator('#minimapCanvas');
    await expect(map).toBeHidden();
    const lose = () => page.evaluate(async () => {
        T.safe();
        const { isWrongTurn } = await import('/assets/js/modules/Maze.js'), { Globals } = T;
        for (let i = 0; i + 1 < Globals.goldenPath.length; i++) {
            const [x, y] = T.here().split(',').map(Number);
            const wrong = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([a, b]) => `${x + a},${y + b}`).find(c => Globals.levelMap[c] && isWrongTurn(T.here(), c));
            if (wrong) { T.go(wrong); return T.here(); }
            T.go(Globals.goldenPath[i + 1]);
        }
    });
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush()); // skip the level intros
    for (let n = 1; n <= 4; n++) expect(await lose()).toBe('0,0');
    await page.waitForTimeout(200);
    await expect(map).toBeHidden();
    await lose();
    await expect(map).toBeVisible();
    await expect(page.locator('#narrator')).toContainText('a map', { timeout: 20000 });
    // A fresh maze hides it again
    await page.evaluate(() => T.Globals.restartGame(false));
    await page.waitForFunction(() => !T.Globals.isInitializing && !T.Globals.isGameStarting && T.Globals.gameState === 1);
    await expect(map).toBeHidden();
});

test('maze: always the full length, with wrong doors along the way and every secret room', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 6);
    await tools(page);
    const r = await page.evaluate(async () => {
        const { isWrongTurn } = await import('/assets/js/modules/Maze.js'), { Globals } = T;
        const D = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] }, bad = [];
        for (let s = 0; s < 1000; s++) {
            Globals.setSeed(s);
            T.L.generateLevel(15);
            const path = Globals.goldenPath;
            let wrong = 0;
            path.slice(0, -1).forEach((c, i) => {
                Globals.goldenPathIndex = i;
                const [x, y] = c.split(',').map(Number);
                for (const [side, [a, b]] of Object.entries(D)) {
                    const n = `${x + a},${y + b}`, door = Globals.levelMap[c].roomData.doors[side];
                    if (Globals.levelMap[n] && door?.active && !door.hidden && isWrongTurn(c, n)) wrong++;
                }
            });
            const secrets = Globals.trophyCoord && Globals.homeCoord && Globals.matrixCoord && Object.values(Globals.levelMap).some(m => m.roomData.name === 'Hidden Stash');
            if (path.length !== 16 || wrong < 1 || !secrets) bad.push([s, path.length, wrong]);
        }
        return bad;
    });
    expect(r).toEqual([]);
});

test('3D glasses: walls, obstacles, shut doors, items and the player get sides, and only with the glasses on', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    const r = await page.evaluate(async () => {
        const at = p => import(`/assets/js/modules/${p}.js`);
        const { Globals } = T, c = Globals.ctx, G = await at('Glasses'), R = await at('Render'), O = await at('Obstacles'), P = await at('Pickups'), E = await at('Entities');
        // Draw only this, and look at one pixel of it
        const pixel = (draw, x, y) => {
            c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
            c.clearRect(0, 0, Globals.canvas.width, Globals.canvas.height);
            draw();
            const p = c.getImageData(x, y, 1, 1).data;
            c.restore();
            return p[3] > 0;
        };
        Globals.roomData = { doors: { left: { active: 1, locked: 1, forcedOpen: true } }, obstacles: [] };
        Globals.enemies = [];
        const look = () => {
            const obstacle = type => { Globals.roomData.obstacles = [{ type, x: 200, y: 200, w: 60, h: 60 }]; return pixel(O.drawObstacles, 263, 230); };
            const out = { room: pixel(G.drawRoomWalls, 12, 100), wall: obstacle('wall'), crate: obstacle('crate'), pit: obstacle('pit') };
            out.door = pixel(R.drawDoors, 18, Math.round(Globals.canvas.height / 2) + 10);
            Globals.groundItems = [{ x: 300, y: 300, data: { type: 'gun', name: '' } }];
            out.item = pixel(P.drawItems, 310, 304);
            Object.assign(Globals.player, { x: 300, y: 300, size: 20, lastMoveX: -1, lastMoveY: 0 });
            out.player = pixel(E.drawPlayer, 318, 318);
            return out;
        };
        Globals.player['3dglasses'] = false;
        const off = look();
        Globals.player['3dglasses'] = true;
        return { off, on: look() };
    });
    const all = v => ({ room: v, wall: v, crate: v, pit: false, door: v, item: v, player: v });
    expect(r).toEqual({ off: all(false), on: all(true) });
    expect(errors).toEqual([]);
});

test('the upgrade room has its own lines, not the shop\'s', async ({ page }) => {
    test.setTimeout(90000);
    const errors = await openGame(page);
    await playLevel(page, 4);
    const voice = page.locator('#narrator');
    await expect(voice).toBeHidden({ timeout: 20000 });
    await page.evaluate(async () => {
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        emit(EVENTS.ROOM_ENTERED, { room: { type: 'shop', templateId: 'upgrade', name: 'Upgrade Room' }, firstVisit: true });
    });
    // (after whatever the level was still saying)
    const seen = new Set();
    await expect.poll(async () => { seen.add(await voice.textContent().catch(() => '')); return [...seen].join(' | '); }, { timeout: 40000, intervals: [100] }).toContain('more of you. as if that ever helped.');
    expect([...seen].join(' ')).not.toContain('civil');
    expect(errors).toEqual([]);
});

test('an enemy boxed in by crates stays there; with no bomb to get at it, the Keeper only laughs and the lock switch comes to you', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await tools(page);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush());
    const r = await page.evaluate(async () => {
        const { Globals } = T;
        const En = await import('/assets/js/modules/Enemies.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        const box = (cx, cy) => [
            { type: 'crate', x: cx - 80, y: cy - 80, w: 160, h: 30 }, { type: 'crate', x: cx - 80, y: cy + 50, w: 160, h: 30 },
            { type: 'crate', x: cx - 80, y: cy - 50, w: 30, h: 100 }, { type: 'crate', x: cx + 50, y: cy - 50, w: 30, h: 100 },
        ];
        Globals.roomData.obstacles = box(300, 300);
        Object.assign(Globals.player, { x: 900, y: 500 });
        const pad = { type: 'gauntlet', x: 300, y: 300, size: 38, hp: 6 };
        En.finishSpawn([pad]);
        const movedOut = Math.hypot(pad.x - 300, pad.y - 300) > 1;
        // No bombs: stuck
        Globals.groundItems = []; Globals.player.inventory.bombs = 0;
        Globals.roomData.cleared = false;
        Globals.levelMap[`${Globals.player.roomX},${Globals.player.roomY}`].cleared = false;
        Object.assign(pad, { x: 300, y: 300 });
        // Minions pressed against the inside walls are walled in too
        const minions = [[300 - 25, 300 - 25], [300 + 25, 300 + 25], [300 - 25, 300 + 25]].map(([x, y]) => ({ type: 'grunt', x, y, size: 25, hp: 1 }));
        Globals.enemies = [pad, ...minions];
        return { movedOut, walled: !O.canReach(300, 300, pad.size) && minions.every(m => !O.canReach(m.x, m.y, m.size)) };
    });
    expect(r).toEqual({ movedOut: false, walled: true });
    // A bomb lying where you can pick it up: no help
    const lying = await page.evaluate(async () => {
        const G = await import('/assets/js/modules/Gift.js');
        T.Globals.groundItems = [{ x: 700, y: 450, size: 15, data: { type: 'bomb' } }];
        const withBomb = G.walledIn();
        T.Globals.groundItems = [];
        return [withBomb, G.walledIn()];
    });
    expect(lying).toEqual([null, 'bomb']);
    // He laughs, but no bomb: the lock switch comes to you instead (Escape.js)
    await expect.poll(() => page.evaluate(() => !!T.Globals.roomData._switchBrought), { timeout: 15000 }).toBe(true);
    const after = await page.evaluate(() => ({ bombs: T.Globals.groundItems.filter(i => /bomb/.test(i.data.location || '')).length, lock: !!T.Globals.switches.find(s => s.action === 'lock') }));
    expect(after).toEqual({ bombs: 0, lock: true });
});
