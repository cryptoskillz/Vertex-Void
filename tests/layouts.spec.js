// Hand-made tile-grid rooms, the optional side rooms (item, challenge, sacrifice), and rooms that fit the screen
const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

test('every hand-made room, mirrored and flipped every way, lets each door reach every other door with no enemy inside an obstacle', async ({ page }) => {
    await openGame(page);
    const result = await page.evaluate(async () => {
        const G = await import('/assets/js/modules/RoomGrid.js');
        const { rooms } = await (await fetch('/json/rooms/layouts/manifest.json')).json();
        const game = await (await fetch('/json/game.json')).json();
        const templates = {};
        for (const t of ['grunt', 'tank', 'gauntlet']) templates[t] = await (await fetch(`/json/enemies/${t}.json`)).json();
        const size = g => (templates[g.type]?.size || 25) * (game.enemyConfig.variantStats[g.variant]?.size || 1);
        const problems = [], shapes = new Set(), hardness = [];
        let treasure = 0;
        for (const r of rooms) {
            const room = await (await fetch(`/json/rooms/${r}/room.json`)).json();
            shapes.add(room.shape);
            hardness.push(room.hardness);
            treasure += (room.treasure || []).length;
            if (room.grid !== 40 || !room.mirror) problems.push(`${r}: not a mirrorable grid room`);
            if (G.offGrid(room).length) problems.push(`${r}: obstacles off the grid`);
            if (room.width % 40 || room.height % 40) problems.push(`${r}: size off the grid`);
            for (const [fx, fy] of [[false, false], [true, false], [false, true], [true, true]]) {
                const copy = G.mirrorRoom(JSON.parse(JSON.stringify(room)), fx, fy);
                G.unreachableDoors(copy).forEach(p => problems.push(`${r} ${copy.flipped || '-'}: no way ${p}`));
                G.enemiesInObstacles(copy, size).forEach(e => problems.push(`${r} ${copy.flipped || '-'}: ${e.type} inside a ${e.obstacle.type}`));
            }
        }
        return { count: rooms.length, problems, shapes: [...shapes].sort(), hardness, treasure };
    });
    expect(result.problems).toEqual([]);
    expect(result.count).toBeGreaterThanOrEqual(30);
    expect(result.shapes).toEqual(['L', 'corridor', 'double', 'std', 'tall', 'vcorridor', 'wide'].sort());
    // Easy, middling and hard rooms, and a few with something to find
    [[1, 3], [4, 6], [7, 9]].forEach(([lo, hi]) => expect(result.hardness.filter(h => h >= lo && h <= hi).length).toBeGreaterThanOrEqual(8));
    expect(result.treasure).toBeGreaterThanOrEqual(4);
});

test('mirroring moves obstacles, enemies, turrets and doors together, and flipping twice puts it all back', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(async () => {
        const G = await import('/assets/js/modules/RoomGrid.js');
        const room = {
            width: 1280, height: 720,
            doors: { left: { locked: 1, active: 1 }, right: { locked: 0, active: 0 } },
            obstacles: [{ type: 'wall', x: 80, y: 40, w: 120, h: 40 }],
            enemies: [{ type: 'grunt', x: 100, y: 60 }, { type: 'tank', turret: { active: true, x: 300, y: 200 } }, { type: 'grunt', moveType: { x: 0, y: 0 } }],
            treasure: [{ x: 140, y: 100 }],
        };
        const before = JSON.stringify(room);
        G.mirrorRoom(room, true, false);
        const once = JSON.parse(JSON.stringify(room));
        G.mirrorRoom(room, true, false);
        delete room.flipped;
        return { once, back: JSON.stringify(room) === before };
    });
    expect(r.once.obstacles[0]).toEqual({ type: 'wall', x: 1080, y: 40, w: 120, h: 40 });
    expect(r.once.enemies[0]).toMatchObject({ x: 1180, y: 60 });
    expect(r.once.enemies[1].turret).toMatchObject({ x: 980, y: 200 });
    expect(r.once.enemies[2].moveType).toEqual({ x: 0, y: 0 }); // "anywhere" stays anywhere
    expect(r.once.treasure[0]).toEqual({ x: 1140, y: 100 });
    expect(r.once.doors.right).toEqual({ locked: 1, active: 1 });
    expect(r.back).toBe(true);
});

test('the levels use the hand-made rooms in all four forms, and every generated room keeps its doors reachable', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 6);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        const G = await import('/assets/js/modules/RoomGrid.js');
        const flips = new Set(), ids = new Set(), problems = [];
        for (let i = 0; i < 40; i++) {
            generateLevel(Globals.gameData.NoRooms);
            Object.entries(Globals.levelMap).forEach(([c, e]) => {
                const room = e.roomData;
                if (room._type && room._type !== 'normal') return;
                if (room.grid) { ids.add(room.templateId); flips.add(room.flipped || '-'); }
                // Doors that lead somewhere must be reachable from each other
                const doors = Object.entries(room.doors || {}).filter(([, d]) => d?.active && !d.hidden).map(([n]) => n);
                if (doors.length > 1) G.unreachableDoors(room, { doors, spikesBlock: false }).forEach(p => problems.push(`${room.templateId} ${room.layout || ''} ${room.width}x${room.height}: ${p}`));
            });
        }
        return { flips: [...flips].sort(), ids: ids.size, problems };
    });
    expect(r.problems).toEqual([]);
    expect(r.flips).toEqual(['-', 'x', 'xy', 'y']);
    expect(r.ids).toBeGreaterThan(10);
});

test('item, challenge and sacrifice rooms sit on dead ends off the path, behind marked doors', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 8);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        const seen = { item: 0, challenge: 0, sacrifice: 0 }, problems = [];
        const dirs = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
        for (let i = 0; i < 30; i++) {
            generateLevel(Globals.gameData.NoRooms);
            Object.entries(Globals.extraRooms || {}).forEach(([c, type]) => {
                seen[type]++;
                if (Globals.goldenPath.includes(c)) problems.push(`${type} on the path`);
                const room = Globals.levelMap[c].roomData;
                if (room._type !== type) problems.push(`${type} room has type ${room._type}`);
                const [x, y] = c.split(',').map(Number);
                const ways = Object.entries(dirs).filter(([n, [dx, dy]]) => room.doors[n]?.active && Globals.levelMap[`${x + dx},${y + dy}`]);
                if (ways.length !== 1) problems.push(`${type} has ${ways.length} doors`);
                ways.forEach(([n, [dx, dy]]) => {
                    const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[n];
                    if (Globals.levelMap[`${x + dx},${y + dy}`].roomData.doors[opposite]?.leadsTo !== type) problems.push(`${type} door not marked`);
                });
            });
        }
        return { seen, problems };
    });
    expect(r.problems).toEqual([]);
    expect(r.seen.item).toBe(30); // every level 8 has one
    expect(r.seen.challenge).toBeGreaterThan(5);
    expect(r.seen.sacrifice).toBeGreaterThan(5);
});

// Put the player in a copy of one of the side room templates
async function enterTemplate(page, type) {
    await page.evaluate(async (type) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const F = await import('/assets/js/modules/RoomFeatures.js');
        const room = await (await fetch(`/json/rooms/special/${type}/room.json`)).json();
        room._type = type;
        Globals.roomData = room;
        Globals.canvas.width = room.width; Globals.canvas.height = room.height;
        Globals.enemies = [];
        Globals.groundItems = [];
        Object.assign(Globals.player, { x: 100, y: 360, vx: 0, vy: 0, invulnUntil: 0, hp: 3 });
        F.enterRoomFeatures(room, true);
    }, type);
}

test('an item room offers two items on stands; take one and the other is gone', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    await enterTemplate(page, 'item');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const F = await import('/assets/js/modules/RoomFeatures.js');
        const offered = Globals.groundItems.filter(i => i.choice === 'stands').map(i => i.data.name);
        // Shoving an item doesn't move it off its stand
        Globals.groundItems[0].vx = 20;
        F.updateRoomFeatures();
        const stayed = Globals.groundItems[0].x === Globals.roomData.stands[0].x;
        // Take the first one: the other spins away for a moment, and can't be picked up meanwhile
        Globals.groundItems.splice(0, 1);
        F.updateRoomFeatures();
        const going = Globals.groundItems.map(i => !!i.vanishing);
        await new Promise(res => setTimeout(res, F.VANISH_MS + 100));
        F.updateRoomFeatures();
        return { offered, stayed, going, left: Globals.groundItems.length, chosen: Globals.roomData._chosen };
    });
    expect(r.offered.length).toBe(2);
    expect(r.offered[0]).not.toBe(r.offered[1]);
    expect(r.stayed).toBe(true);
    expect(r.going).toEqual([true]);
    expect(r.left).toBe(0);
    expect(r.chosen).toBe(true);
});

test('the sacrifice altar takes a heart and pays, never takes your last heart, and runs out', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    await enterTemplate(page, 'sacrifice');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const F = await import('/assets/js/modules/RoomFeatures.js');
        const p = Globals.player, a = Globals.roomData.altar;
        const step = () => { Object.assign(p, { x: a.x, y: a.y }); F.updateRoomFeatures(); Object.assign(p, { x: 100, y: 360 }); F.updateRoomFeatures(); };
        p.hp = 10;
        step();
        const afterOne = { hp: p.hp, uses: Globals.roomData._altarUses };
        step(); step();
        const items = Globals.groundItems.filter(i => i.data?.type !== 'shard').length;
        p.hp = 1;
        step();
        const lastHeart = { hp: p.hp, uses: Globals.roomData._altarUses };
        p.hp = 10;
        for (let i = 0; i < 10; i++) step();
        return { afterOne, items, lastHeart, finalUses: Globals.roomData._altarUses, finalHp: p.hp };
    });
    expect(r.afterOne).toEqual({ hp: 9, uses: 1 });
    expect(r.items).toBeGreaterThanOrEqual(1); // the second and third pay out items
    expect(r.lastHeart).toEqual({ hp: 1, uses: 3 });
    expect(r.finalUses).toBe(6);
    expect(r.finalHp).toBe(7); // only three more were taken before it ran out
});

test('a challenge room fights in waves and pays better than a normal room', async ({ page }) => {
    await openGame(page);
    const room = await page.evaluate(async () => (await fetch('/json/rooms/special/challenge/room.json')).json());
    expect(room.rush.waves.length).toBeGreaterThanOrEqual(3);
    expect(room.item.rare.dropChance).toBeGreaterThan(0.5);
    expect(room.item.legendary.dropChance).toBeGreaterThan(0);
});

test('hidden treasure appears the first time you come in, and only then', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const F = await import('/assets/js/modules/RoomFeatures.js');
        const room = await (await fetch('/json/rooms/layouts/06_crate_stash/room.json')).json();
        Globals.groundItems = [];
        F.enterRoomFeatures(room, true);
        const first = Globals.groundItems.filter(i => i.treasure).map(i => ({ x: i.x, y: i.y }));
        Globals.groundItems = [];
        F.enterRoomFeatures(room, false);
        return { first, spot: room.treasure[0], again: Globals.groundItems.length };
    });
    expect(r.first).toEqual([r.spot]);
    expect(r.again).toBe(0);
});

test('rooms fill the window at one scale, bigger rooms shrink to fit, and it follows the window size', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await openGame(page);
    const at = (w, h) => page.evaluate(async ([w, h]) => {
        const { roomScale } = await import('/assets/js/modules/Viewport.js');
        return roomScale(w, h);
    }, [w, h]);
    const std = await at(1280, 720);
    expect(std).toBeGreaterThan(1.1);                  // a big screen gets a big room
    expect(await at(800, 600)).toBeCloseTo(std, 5);    // smaller rooms keep the same scale
    expect(await at(1600, 1040)).toBeLessThan(std);    // a double room shrinks to fit
    expect(1600 * await at(1600, 1040)).toBeLessThanOrEqual(1920);
    expect(1040 * await at(1600, 1040)).toBeLessThanOrEqual(1080);

    // The canvas on screen follows
    await playLevel(page, 5);
    const shown = () => page.evaluate(() => {
        const c = document.getElementById('gameCanvas');
        return { w: c.width, h: c.height, cssW: c.getBoundingClientRect().width };
    });
    await expect.poll(async () => (await shown()).cssW).toBeGreaterThan(1300);
    // A small laptop: the room still fits
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(async () => (await shown()).cssW).toBeLessThan(1280);
    const s = await shown();
    expect(s.w).toBe(1280); // the room itself is the same size in the game
});

test('a seed gives the same level on a big screen and a small one', async ({ page }) => {
    const levelFor = async (w, h) => {
        await page.setViewportSize({ width: w, height: h });
        await openGame(page);
        await loadLevel(page, 6);
        return page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const { generateLevel } = await import('/assets/js/modules/Level.js');
            Globals.setSeed(12345);
            generateLevel(Globals.gameData.NoRooms);
            return Object.entries(Globals.levelMap).map(([c, e]) => `${c}:${e.roomData.templateId}:${e.roomData.width}x${e.roomData.height}:${e.roomData.flipped || ''}`).sort();
        });
    };
    const big = await levelFor(1920, 1080);
    const small = await levelFor(1280, 720);
    expect(big).toEqual(small);
});

test('the walls stop your edge, not your middle: in the tank pipe the gap above a crate is always too narrow, however you come at it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const room = await (await fetch('/json/rooms/layouts/12_tank_pipe/room.json')).json();
        room.enemies = [];
        const [x, y] = G.goldenPath[1].split(',').map(Number);
        G.levelMap[`${x},${y}`].roomData = Object.assign(room, { doors: G.levelMap[`${x},${y}`].roomData.doors });
        G.player.invuln = true;
        R.changeRoom(x - G.player.roomX, y - G.player.roomY);
        const wait = ms => new Promise(r => setTimeout(r, ms));
        await wait(300);
        const hold = async (keys, ms) => { keys.forEach(k => G.keys[k] = true); await wait(ms); keys.forEach(k => G.keys[k] = false); };
        // Push up into the top wall: you stop with your edge against it
        Object.assign(G.player, { x: 380, y: 120 });
        await hold(['KeyW'], 800);
        const topY = G.player.y, size = G.player.size;
        // Along the top past the crate at x 480 (top 40): blocked, now and later
        const past = [];
        for (let i = 0; i < 2; i++) {
            Object.assign(G.player, { x: 380, y: 120 });
            await hold(['KeyW'], 600);
            await hold(['KeyW', 'KeyD'], 1200);
            past.push(G.player.x > 540);
            await wait(1500);
        }
        return { topY, size, past };
    });
    expect(r.topY).toBeGreaterThanOrEqual(20 + r.size - 0.5);
    expect(r.past).toEqual([false, false]);
});

test('every door leads somewhere that has a door back, on every level, and walking through and back brings you home', async ({ page }) => {
    await openGame(page);
    const problems = [];
    for (let lvl = 0; lvl <= 13; lvl++) {
        await loadLevel(page, lvl);
        problems.push(...await page.evaluate(async () => {
            const { Globals: G } = await import('/assets/js/modules/Globals.js');
            const { generateLevel } = await import('/assets/js/modules/Level.js');
            const dirs = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
            const opp = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
            const out = [];
            for (const seed of [663746, 7, 12345]) {
                G.setSeed(seed);
                generateLevel(G.gameData.NoRooms);
                for (const [c, cell] of Object.entries(G.levelMap)) {
                    const [x, y] = c.split(',').map(Number);
                    for (const [n, [dx, dy]] of Object.entries(dirs)) {
                        if (!cell.roomData?.doors?.[n]?.active) continue;
                        const nb = G.levelMap[`${x + dx},${y + dy}`];
                        if (!nb) out.push(`level ${G.gameData.name} seed ${seed}: ${c} ${n} door leads nowhere`);
                        else if (!nb.roomData?.doors?.[opp[n]]?.active) out.push(`level ${G.gameData.name} seed ${seed}: ${c} ${n} has no door back`);
                    }
                }
            }
            return out;
        }));
    }
    expect(problems).toEqual([]);
    // Walking: through a door and back again is where you started (not a maze, where a wrong door sends you to the start)
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const walked = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const dirs = [[0, -1], [0, 1], [-1, 0], [1, 0]], names = ['top', 'bottom', 'left', 'right'];
        const out = [];
        for (const c of Object.keys(G.levelMap)) {
            const [x, y] = c.split(',').map(Number);
            dirs.forEach(([dx, dy], i) => {
                if (!G.levelMap[c].roomData?.doors?.[names[i]]?.active || !G.levelMap[`${x + dx},${y + dy}`]) return;
                R.changeRoom(x - G.player.roomX, y - G.player.roomY);
                R.changeRoom(dx, dy);
                const mid = `${G.player.roomX},${G.player.roomY}`;
                R.changeRoom(-dx, -dy);
                const back = `${G.player.roomX},${G.player.roomY}`;
                if (mid !== `${x + dx},${y + dy}` || back !== c) out.push(`${c} ${names[i]}: to ${mid}, back to ${back}`);
            });
        }
        return out;
    });
    expect(walked).toEqual([]);
});
