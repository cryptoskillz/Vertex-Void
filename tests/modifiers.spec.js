const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel, pickUp } = require('./helpers');

// Turn the current room into a test room. Its one enemy stands still (and can't hurt) in a corner.
async function enterRoom(page, room) {
    await page.evaluate(async (room) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        Globals.canvas.width = room.width || 800; Globals.canvas.height = room.height || 600;
        Globals.roomData = { name: 'Test', hardness: 5, doors: {}, obstacles: [], width: 800, height: 600, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100, moveType: { type: 'static', x: 100, y: 100 } }], ...room };
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2, roomX: 5, roomY: 5, vx: 0, vy: 0, invulnUntil: 0 });
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.roomStartTime = Date.now() + 1e6; // no ghost
        E.spawnEnemies();
        Globals.enemies.forEach(e => { e.speed = 0; e.damage = 0; });
    }, room);
}

const look = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const p = Globals.player, el = document.getElementById('perfect');
    return { x: p.x, y: p.y, size: p.size, hp: p.hp, shrink: Globals.roomShrinkSize, cleared: !!Globals.roomData.cleared, state: Globals.gameState, banner: el.style.display === 'block' ? el.innerText.toUpperCase() : '' };
});

test('a backwards room reverses moving but not aiming, and says so', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const walk = async (key) => {
        const a = await look(page);
        await page.keyboard.down(key); await page.waitForTimeout(250); await page.keyboard.up(key);
        const b = await look(page);
        return [Math.sign(Math.round(b.x - a.x)), Math.sign(Math.round(b.y - a.y))];
    };
    await enterRoom(page, {});
    expect(await walk('d')).toEqual([1, 0]);
    await enterRoom(page, { modifier: 'backwards' });
    await expect.poll(async () => (await look(page)).banner).toBe('CONTROLS REVERSED');
    expect(await walk('d')).toEqual([-1, 0]);
    expect(await walk('a')).toEqual([1, 0]);
    expect(await walk('w')).toEqual([0, 1]);
    expect(await walk('s')).toEqual([0, -1]);
    // Aim: the right arrow still shoots right
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    await page.keyboard.down('ArrowRight');
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.bullets.some(b => b.vx > 0 && Math.abs(b.vy) < b.vx))).toBe(true);
    await page.keyboard.up('ArrowRight');
    // Beaten: the controls are the right way round again
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.enemies = []; Globals.roomData.cleared = true; });
    expect(await walk('d')).toEqual([1, 0]);
    expect(await walk('a')).toEqual([-1, 0]);
    expect(errors).toEqual([]);
});

test('a shrink room closes in, keeps everyone inside, and opens again when cleared', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    // A wall right where the corner enemy gets pushed, and 4000 ms of speed goal (so 40 s to close)
    await enterRoom(page, { modifier: 'shrink', _speedGoal: 4000, obstacles: [{ type: 'wall', x: 125, y: 125, w: 60, h: 60 }] });
    await expect.poll(async () => (await look(page)).banner).toBe('THE WALLS CLOSE IN');
    await page.waitForTimeout(1000);
    const a = await look(page);
    expect(a.shrink).toBeGreaterThan(2);
    expect(a.shrink).toBeLessThan(15);
    // Jump ahead: the ghost's walls and these share a size, and the furthest in wins
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        const p = Globals.player;
        const frames = n => new Promise(res => { const f = () => n-- ? requestAnimationFrame(f) : res(); f(); });
        const out = [];
        for (const s of [60, 110, 160, 220]) {
            p.x = 40; p.y = 300;
            Globals.roomShrinkSize = s;
            await frames(8);
            const now = Globals.roomShrinkSize;
            const ok = (o, kind) => o.x - o.size >= now - 1 && o.y - o.size >= now - 1 && o.x + o.size <= 801 - now && o.y + o.size <= 601 - now && !O.isBlocked(o.x, o.y, o.size - 1, kind);
            out.push(ok(p, 'player') && Globals.enemies.filter(e => !e.isDead).every(e => ok(e, 'enemy')));
        }
        const before = { hp: p.hp, shrink: Globals.roomShrinkSize };
        Globals.enemies.forEach(e => { e.hp = 0; });
        return { out, before };
    });
    expect(r.out).toEqual([true, true, true, true]);
    expect(r.before.hp).toBeGreaterThan(0);
    await expect.poll(async () => { const l = await look(page); return [l.cleared, l.shrink]; }, { timeout: 8000 }).toEqual([true, 0]);
    expect((await look(page)).hp).toBe(r.before.hp);
    expect(errors).toEqual([]);
});

test('a shrink room crushes you if the walls get there first, and the next room is full size', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'shrink', width: 600, height: 450 });
    await page.waitForTimeout(300);
    const shrink = (s) => page.evaluate(async (s) => { (await import('/assets/js/modules/Globals.js')).Globals.roomShrinkSize = s; }, s);
    await shrink(150);
    await page.waitForTimeout(200);
    expect((await look(page)).state).toBe(1); // 450 - 2 * 150 = 150 left: still alive
    // Leaving through a blown-open door puts the walls back at once
    const left = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Globals.player.roomX = 0; Globals.player.roomY = 0;
        const [x, y] = Globals.goldenPath[1].split(',').map(Number);
        R.changeRoom(x, y);
        return Globals.roomShrinkSize;
    });
    expect(left).toBe(0);
    await enterRoom(page, { modifier: 'shrink', width: 600, height: 450 });
    await page.waitForTimeout(300);
    await shrink(165);
    await expect.poll(async () => (await look(page)).state).toBe(2); // game over
    expect(errors).toEqual([]);
});

test('a squeeze room: the room itself snaps smaller in different shapes, the HUD comes in with it, it springs back, and it stops when cleared', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'squeeze', enemies: [{ type: 'grunt', count: 1, x: 640, y: 360, moveType: { type: 'static', x: 640, y: 360 } }] });
    await expect.poll(async () => (await look(page)).banner).toBe('FEEL THE SQUEEZE');
    // Watch it for 25 seconds of play (it can go on to other shapes a few times before it springs back)
    const seen = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        Globals.player.invulnUntil = Date.now() + 60000;
        const out = [];
        for (let i = 0; i < 250; i++) {
            await new Promise(r => setTimeout(r, 100));
            const b = M.squeezeBox(), p = Globals.player, W = Globals.canvas.width, H = Globals.canvas.height;
            out.push({ b: { ...b }, wall: Globals.roomShrinkSize || 0, hud: document.getElementById('hud-side').getBoundingClientRect().left,
                clip: Globals.canvas.style.clipPath, inside: p.x >= b.l && p.x <= W - b.r && p.y >= b.t && p.y <= H - b.b });
        }
        return out;
    });
    const sum = f => f.b.l + f.b.t + f.b.r + f.b.b;
    const most = seen.reduce((m, f) => sum(f) > sum(m) ? f : m, seen[0]);
    expect(sum(most)).toBeGreaterThan(80);                          // it squeezed
    expect(seen.every(f => f.wall === 0)).toBe(true);                // no walls closing in: the room itself gets smaller
    expect(most.clip).toContain('inset');                            // only what's left of it shows
    expect(seen.every(f => f.inside)).toBe(true);                    // and you stay in it
    expect(Math.max(...seen.map(f => f.hud)) - Math.min(...seen.map(f => f.hud)) > 1 || most.b.l < 1).toBe(true); // the HUD comes in with the left side
    const firstIn = seen.findIndex(f => sum(f) > 80);
    expect(seen.slice(firstIn).some(f => sum(f) === 0)).toBe(true);  // and it springs back out
    expect((await look(page)).state).toBe(1);
    // Beaten: it opens back up and stays open
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.roomFreezeUntil = Date.now() - 2000;
        Globals.enemies.forEach(e => { e.hp = 0; });
    });
    await page.waitForTimeout(2500);
    const after = await page.evaluate(async () => { const M = await import('/assets/js/modules/ModifierEffects.js'); const { Globals } = await import('/assets/js/modules/Globals.js'); const b = M.squeezeBox(); return [b.l + b.t + b.r + b.b, Globals.canvas.style.clipPath]; });
    expect(after).toEqual([0, '']);
    expect(errors).toEqual([]);
});

test('a large room makes the player grow, fast and then on and on until it is won, and clearing or leaving it shrinks them back', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const normal = (await look(page)).size;
    await enterRoom(page, { modifier: 'large' });
    await expect.poll(async () => (await look(page)).banner).toBe('YOU ARE GROWING');
    await page.waitForTimeout(1500);
    const a = await look(page);
    expect(a.size).toBeGreaterThan(normal + 3); // enough to see straight away
    expect(a.size).toBeLessThan(normal + 15);
    // Run the room's clock on: every call counts as a frame
    const speedBefore = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { updateModifier } = await import('/assets/js/modules/ModifierEffects.js');
        const real = Date.now, speed = Globals.player.speed;
        let t = real();
        Date.now = () => t;
        for (let i = 0; i < 600; i++) { t += 100; updateModifier(); }
        Date.now = real;
        return speed === Globals.player.speed;
    });
    expect(speedBefore).toBe(true);
    // 45 after 15 s, then 2 a second for the next 45 s (plus the second and a half already played)
    const big = (await look(page)).size;
    expect(big).toBeGreaterThanOrEqual(135);
    expect(big).toBeLessThan(142);
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.enemies.forEach(e => { e.hp = 0; }); });
    await expect.poll(async () => { const l = await look(page); return [l.cleared, l.size]; }, { timeout: 8000 }).toEqual([true, normal]);

    // Leaving early
    await enterRoom(page, { modifier: 'large' });
    await page.waitForTimeout(800);
    expect((await look(page)).size).toBeGreaterThan(normal);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Globals.player.roomX = 0; Globals.player.roomY = 0;
        const next = Globals.goldenPath[1];
        delete Globals.levelMap[next].roomData.modifier;
        R.changeRoom(...next.split(',').map(Number));
    });
    expect((await look(page)).size).toBe(normal);
    expect(errors).toEqual([]);
});

test('levels hand modifiers out to a share of their normal rooms, at least one, spread over the types, and they add 1 to the hardness', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        const { MODIFIERS } = await import('/assets/js/modules/RoomModifiers.js');
        const { roomHardness } = await import('/assets/js/modules/Rewards.js');
        const count = () => {
            let normal = 0, modified = 0, wrong = 0, fewest = Infinity, unfair = 0;
            const names = new Set();
            for (let i = 0; i < 60; i++) {
                generateLevel(Globals.gameData.NoRooms);
                let here = 0;
                const kinds = {};
                Object.values(Globals.levelMap).forEach(({ roomData: r }) => {
                    if (!r._type || r._type === 'normal') { normal++; if (r.modifier) { modified++; here++; names.add(r.modifier); kinds[r.modifier] = (kinds[r.modifier] || 0) + 1; } }
                    else if (r.modifier && r._type !== 'puzzle') wrong++; // (a puzzle room can bring its own: the mirror)
                });
                fewest = Math.min(fewest, here);
                // Dealt from a deck: no type twice before every type once
                const most = Math.max(0, ...Object.values(kinds));
                if (most > Math.ceil(here / Globals.gameData.modifiers.length)) unfair++;
            }
            return { share: modified / normal, wrong, names: [...names].sort(), fewest, unfair };
        };
        const asShipped = count();
        Globals.gameData.modifierChance = 1;
        const always = count();
        Globals.gameData.modifierChance = 0;
        const least = count();
        Globals.gameData.minModifiers = 0;
        const never = count();
        const name = Object.keys(MODIFIERS)[0];
        return {
            asShipped, always, least, never, level: [...Globals.gameData.modifiers].sort(),
            hard: [{ hardness: 5 }, { hardness: 5, modifier: name }, { hardness: 10, modifier: name }, { hardness: 5, modifier: name, isBoss: true }, { hardness: 5, modifier: 'nope' },
            { hardness: 5, modifier: name, enemies: [{ type: 'grunt', count: 1 }], rush: { waves: 3 } }].map(x => roomHardness(x)),
        };
    });
    expect(r.asShipped.share).toBeGreaterThan(0.1);
    expect(r.asShipped.share).toBeLessThan(0.3);
    expect(r.asShipped).toMatchObject({ wrong: 0, unfair: 0 });
    expect(r.asShipped.fewest).toBeGreaterThanOrEqual(1);
    expect(r.always).toEqual({ share: 1, wrong: 0, names: r.level, fewest: r.always.fewest, unfair: 0 });
    expect(r.least.fewest).toBe(1); // a share of 0 still gets the one
    expect(r.least.share).toBeLessThan(0.15);
    expect(r.never).toMatchObject({ share: 0, wrong: 0, names: [] });
    expect(r.hard).toEqual([5, 6, 10, 5, 5, 8]);
});

test('every level with rooms of enemies has at least one special room, and any type can come up', async ({ page }) => {
    test.setTimeout(120000);
    await openGame(page);
    const seen = {};
    for (const level of [4, 5, 6, 7, 8, 10]) {
        await loadLevel(page, level);
        seen[level] = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const { generateLevel } = await import('/assets/js/modules/Level.js');
            let fewest = Infinity;
            const names = new Set();
            for (let i = 0; i < 25; i++) {
                generateLevel(Globals.gameData.NoRooms);
                const twists = Object.values(Globals.levelMap).map(m => m.roomData.modifier).filter(Boolean);
                twists.forEach(n => names.add(n));
                fewest = Math.min(fewest, twists.length);
            }
            return { fewest, names: [...names].sort(), list: [...Globals.gameData.modifiers].sort() };
        });
    }
    for (const [level, s] of Object.entries(seen)) {
        expect(s.fewest, `level ${level}`).toBeGreaterThanOrEqual(1);
        expect(s.names.every(n => s.list.includes(n)), `level ${level}`).toBe(true);
    }
    // The ghost chase leaves out the twists that close the walls (she does that already)
    expect(seen[7].list).not.toContain('shrink');
    expect(seen[7].list).not.toContain('squeeze');
    expect(seen[7].list).not.toContain('spiral');
    // Level 4 has no list of its own: it gets the default, every type
    const all = await page.evaluate(async () => Object.keys((await import('/assets/js/modules/RoomModifiers.js')).MODIFIERS).sort());
    expect(seen[4].list).toEqual(all);
});

test('the room editor sets the modifier', async ({ page }) => {
    await page.goto('/editor.html');
    await expect(page.locator('#rewardPreview')).toContainText('Perfect:');
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const room = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue());
    };
    await page.fill('#roomHardness', '5');
    await page.dispatchEvent('#roomHardness', 'change');
    await page.selectOption('#roomModifier', 'backwards');
    expect((await room()).modifier).toBe('backwards');
    await expect(page.locator('#rewardPreview')).toContainText('Hardness 6');
    await page.selectOption('#roomModifier', '');
    expect((await room()).modifier).toBeUndefined();
});

for (const modifier of ['rotate', 'spiral', 'dizzy']) test(`a ${modifier} room: ${modifier === 'dizzy' ? 'the controls turn with it' : 'up is always up on screen'}`, async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    await enterRoom(page, { modifier });
    await page.waitForFunction(async () => (await import('/assets/js/modules/Globals.js')).Globals.roomTurn > 0);
    const keys = { w: [0, -1], d: [1, 0], ArrowUp: [0, -1], ArrowRight: [1, 0] };
    for (const turn of [90, 135, 270]) for (const [key, want] of Object.entries(keys)) {
        // Hold the room at this angle for a few frames and see which way things go on screen
        const got = await page.evaluate(async ([turn, key]) => {
            const { Globals } = await import('/assets/js/modules/Globals.js'), p = Globals.player;
            const E = await import('/assets/js/modules/Entities.js');
            Object.assign(p, { x: 400, y: 300, vx: 0, vy: 0, lastShot: 0 });
            Globals.bullets = [];
            Globals.roomTurn = turn;
            const code = key.length === 1 ? 'Key' + key.toUpperCase() : key;
            Globals.keys[code] = true;
            let x, y;
            if (key.length === 1) { E.updateMovementAndDoors({}, true); x = p.x - 400; y = p.y - 300; }
            else { E.updateShooting(); ({ vx: x, vy: y } = Globals.bullets[0]); }
            Globals.keys[code] = false;
            // As it looks: turned with the room
            const a = turn * Math.PI / 180, len = Math.hypot(x, y);
            return { screen: [(x * Math.cos(a) - y * Math.sin(a)) / len, (x * Math.sin(a) + y * Math.cos(a)) / len], room: [x / len, y / len], len };
        }, [turn, key]);
        const dir = modifier === 'dizzy' ? got.room : got.screen;
        expect(dir[0], `${key} at ${turn}`).toBeCloseTo(want[0], 5);
        expect(dir[1], `${key} at ${turn}`).toBeCloseTo(want[1], 5);
        if (key.length === 1) expect(got.len).toBeCloseTo(await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.player.speed), 5);
    }
    expect(errors).toEqual([]);
});

test('a wobble room sways a little, leaves the controls alone, and settles when it is beaten', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'wobble' });
    const look = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const [, deg] = /rotate\((.+?)deg\)/.exec(Globals.canvas.style.transform) || [0, null];
        return { deg: deg === null ? null : Number(deg), turn: Globals.roomTurn };
    });
    await expect.poll(async () => Math.abs((await look()).deg || 0), { timeout: 8000 }).toBeGreaterThan(1);
    for (let i = 0; i < 10; i++) {
        const { deg, turn } = await look();
        expect(Math.abs(deg)).toBeLessThanOrEqual(1.8);
        expect(turn).toBe(0);
        await page.waitForTimeout(100);
    }
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.enemies = []; Globals.roomData.cleared = true; });
    await expect.poll(async () => (await look()).deg, { timeout: 4000 }).toBe(null);
    expect(errors).toEqual([]);
});

test('a wave room ripples the picture, not the room, and goes flat when it is beaten', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'wave' });
    const before = await look(page);
    const wave = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { waveAmount } = await import('/assets/js/modules/Wave.js');
        // Where the room's left border is on each row, from the pixels: straight is the same everywhere
        const { width, height } = Globals.canvas, data = Globals.ctx.getImageData(0, 0, 60, height).data, edge = [];
        for (let y = 60; y < height - 60; y += 10) { let x = 0; while (x < 60 && data[(y * 60 + x) * 4 + 3] < 128) x++; edge.push(x); }
        return { amount: waveAmount(), bend: Math.max(...edge) - Math.min(...edge), css: Globals.canvas.classList.contains('wave'), turn: Globals.roomTurn, size: [width, height] };
    });
    await expect.poll(async () => (await wave()).amount, { timeout: 8000 }).toBe(1);
    const w = await wave();
    expect(w.bend).toBeGreaterThan(20);
    expect(w).toMatchObject({ css: true, turn: 0, size: [800, 600] });
    const after = await look(page);
    expect([after.x, after.y]).toEqual([before.x, before.y]);
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.enemies = []; Globals.roomData.cleared = true; });
    await expect.poll(async () => { const { amount, css } = await wave(); return [amount, css]; }, { timeout: 4000 }).toEqual([0, false]);
    expect(errors).toEqual([]);
});

test('a large room: the bigger you grow, the heavier you are (you slide on), the more you pull things in, and the bigger your shots', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'large', enemies: [{ type: 'grunt', count: 1, x: 1100, y: 600, moveType: { type: 'static', x: 1100, y: 600 } }] });
    await page.waitForTimeout(300);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        const E = await import('/assets/js/modules/Entities.js');
        const W = await import('/assets/js/modules/Weapons.js');
        const p = Globals.player;
        Globals.roomFreezeUntil = Date.now() - 2000;
        // Run the room's clock on half a minute, so you have grown
        let t = Date.now();
        Date.now = () => t;
        for (let i = 0; i < 300; i++) { t += 100; M.updateModifier(); }
        Object.assign(p, { x: 150, y: 300 }); // (room to slide before your edge meets the wall)
        // Walk right for a while, then let go: you carry on
        const frame = () => { t += 16; E.updateMovementAndDoors({}, true); M.updateModifier(); };
        Globals.keys = { KeyD: true };
        for (let i = 0; i < 40; i++) frame();
        Globals.keys = {};
        const letGo = p.x;
        for (let i = 0; i < 20; i++) frame();
        const slid = p.x - letGo;
        // A pickup nearby drifts in
        const item = { x: p.x + p.size * 3, y: p.y, data: { type: 'shard' } };
        Globals.groundItems = [item];
        const before = item.x - p.x;
        for (let i = 0; i < 20; i++) { t += 16; M.updateModifier(); }
        const pulled = before - (item.x - p.x);
        // Shots
        Globals.bullets = [];
        W.fireBullet(0, 5, 0, 0, 0);
        const shot = Globals.bullets[0]?.size;
        return { growth: M.growth(), slid, pulled, shot, base: Globals.gun.Bullet?.size || 5 };
    });
    expect(r.growth).toBeGreaterThan(2.5);
    expect(r.slid).toBeGreaterThan(10);
    expect(r.pulled).toBeGreaterThan(2);
    expect(r.shot).toBeCloseTo(r.base * r.growth, 0);
    expect(errors).toEqual([]);
});

// Run a squeeze room's clock on by hand (fake time, one frame every 50ms) until done() says so
const squeezeFor = (page, done) => page.evaluate(async (doneSrc) => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const M = await import('/assets/js/modules/ModifierEffects.js');
    const { SFX } = await import('/assets/js/modules/Audio.js');
    const ev = [], sizes = [];
    SFX.squeezeIn = () => ev.push('in'); SFX.squeezeOut = () => ev.push('out');
    (await import('/assets/js/modules/Debug.js')).twistRoom('squeeze');
    await new Promise(r => setTimeout(r, 400));
    Globals.roomFreezeUntil = Date.now() - 2000;
    Globals.player.invulnUntil = Infinity;
    Globals.enemies.forEach(e => { e.hp = 9999; });
    const real = Date.now, done = new Function('ev', 'return ' + doneSrc);
    let t = real();
    Date.now = () => t;
    try {
        for (let i = 0; i < 2400 && !done(ev); i++) {
            t += 50; M.updateModifier();
            const b = M.squeezeBox(); if (ev.length) sizes.push({ n: ev.length, at: ev[ev.length - 1], sum: b.l + b.t + b.r + b.b });
        }
    } finally { Date.now = real; }
    return { ev, sizes };
}, done);

test('a squeeze room makes a sound as it snaps in and as it springs back out', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const { ev } = await squeezeFor(page, "ev.includes('out')");
    expect(ev[0]).toBe('in');
    expect(ev).toContain('out');
    expect(errors).toEqual([]);
});

test('a squeeze room sometimes goes straight on to another size and shape, without springing back out first', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    // Watch a good few squeezes: at least once it goes in, then in again with no spring out between
    const { ev, sizes } = await squeezeFor(page, "ev.filter(e => e === 'out').length >= 6");
    const seq = ev.join(',');
    expect(seq).toContain('in,in');
    // ...and while it goes on to the next shape, the room never opens right up
    const on = sizes.filter((s, i) => i && s.at === 'in' && s.n > 1 && ev[s.n - 2] === 'in');
    expect(on.length).toBeGreaterThan(0);
    expect(Math.min(...on.map(s => s.sum))).toBeGreaterThan(20);
    // ...and it never goes on more than 3 times in a row
    expect(seq).not.toContain('in,in,in,in');
    expect(errors).toEqual([]);
});
