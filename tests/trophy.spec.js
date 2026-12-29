// Trophy room: collection total, kill caps, old save keys and a layout with no overlaps
const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

// Fill the save with kills, put the player in the trophy room and spawn its trophies
async function enterTrophyRoom(page, combos, types = {}) {
    return page.evaluate(async ({ combos, types }) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const room = await (await fetch('/json/rooms/secret/trophy/room.json')).json();
        Globals.killStatsTotal = { types, variants: {}, sizes: {}, combos };
        Globals.roomData = room;
        Globals.canvas.width = room.width;
        Globals.canvas.height = room.height;
        E.spawnEnemies();
        return {
            counts: Globals.trophyCounts,
            trophies: Globals.enemies.filter(e => e.isStatDisplay).map(e => ({ x: e.homeX, y: e.homeY, size: e.size, info: e.displayInfo, detail: e.displayDetail, kills: e.killCount, max: e.maxKills, font: e.labelFont, w: e.labelWidth })),
        };
    }, { combos, types });
}

test('collection total counts every species that can spawn', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 4);
    const { total, expected, oldWrong } = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const T = await import('/assets/js/modules/Trophies.js');
        const tmpl = Globals.enemyTemplates;
        const cfg = Globals.gameData.enemyConfig;
        const normals = Object.values(tmpl).filter(t => !t.special).length;
        const specials = Object.values(tmpl).filter(t => t.special && !t.spawner).length; // a spawn pad isn't a creature
        return {
            total: T.buildTrophyCatalog().length,
            expected: normals * cfg.variants.length * cfg.shapes.length + specials,
            oldWrong: Object.keys(tmpl).length * (cfg.variants.length + cfg.shapes.length), // (the old bug's sum)
        };
    });
    expect(total).toBe(expected);
    expect(total).not.toBe(oldWrong);
});

test('kills, caps and old save keys add up', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 4);
    const { counts, trophies } = await enterTrophyRoom(page, {
        'grunt circle_speedy_star': 4,
        'grunt circle_normal_circle': 2,      // no variant = medium
        'grunt circle_medium_circle': 3,
        'gunner_gunner_square': 5,            // old key: a grunt gunner
        'grunt circle_gunner_square': 1,
        'turret_turret_square': 2,            // old key: a tank turret
        'boss2_normal_circle': 1,
        'boss2_medium_circle': 1,
        'mystery_normal_circle': 9,           // not a species: ignored
    });
    const find = (info, detail) => trophies.find(t => t.info === info && t.detail === detail);

    expect(counts.killed).toBe(5);
    expect(trophies).toHaveLength(5);
    expect(find('grunt', 'speedy star').kills).toBe(4);
    expect(find('grunt', 'medium circle').kills).toBe(5);
    expect(find('grunt', 'gunner square').kills).toBe(6);
    expect(find('tank', 'turret square').kills).toBe(2);
    const boss = trophies.find(t => t.detail === 'boss');
    expect(boss.kills).toBe(2);
    expect(boss.max).toBe(100);
    expect(find('grunt', 'speedy star').max).toBe(1000);
});

test('a full collection starts spread out inside the room, each with its own counter', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 4);
    const combos = await page.evaluate(async () => {
        const T = await import('/assets/js/modules/Trophies.js');
        return Object.fromEntries(T.buildTrophyCatalog().map(s => [s.kind === 'normal' ? s.id : `${s.id}_normal_${s.shape}`, 3]));
    });
    // Everything killed, the ghost included, so the Wanted poster is gone
    const full = await enterTrophyRoom(page, combos, { ghost: 1 });
    expect(full.counts.killed).toBe(full.counts.total);
    expect(full.trophies).toHaveLength(full.counts.total);
    checkLayout(full.trophies, false);

    // Ghost still at large: the poster hangs in the middle and the trophies go round it
    const some = Object.fromEntries(Object.entries(combos).slice(0, 60));
    const partial = await enterTrophyRoom(page, some);
    expect(partial.trophies).toHaveLength(60);
    checkLayout(partial.trophies, true);
});

function checkLayout(trophies, poster) {

    // Each trophy's box: body plus two label lines above and the kill count below
    // (as a tiny one: at full size they spill out of their cells and fill the room, which is the idea)
    const body = 6;
    const boxes = trophies.map(t => ({
        x0: t.x - t.w / 2, x1: t.x + t.w / 2,
        y0: t.y - body - 7 - (t.detail ? 2 : 1) * t.font, y1: t.y + body + t.font + 4,
    }));
    for (const b of boxes) {
        expect(b.x0).toBeGreaterThanOrEqual(0);
        expect(b.x1).toBeLessThanOrEqual(800);
        expect(b.y0).toBeGreaterThanOrEqual(105); // below the COLLECTION header
        expect(b.y1).toBeLessThanOrEqual(600);
        // Clear of the poster (160 x 200 in the middle)
        const hitsPoster = b.x1 > 320 && b.x0 < 480 && b.y1 > 200 && b.y0 < 400;
        if (poster) expect(hitsPoster).toBe(false);
    }
    for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i], b = boxes[j];
            const overlap = a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5;
            expect(overlap, `trophies ${i} and ${j} overlap`).toBe(false);
        }
    }
}

test('trophies wander about, run from the player and stay in the room', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await enterTrophyRoom(page, {
        'grunt circle_medium_circle': 3, 'grunt circle_speedy_star': 4, 'grunt circle_mega_square': 2,
        'tank_turret_square': 2, 'boss2_normal_circle': 1,
    });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        Globals.bombs = [];
        const p = Globals.player;
        const dist = e => Math.hypot(e.x - p.x, e.y - p.y);
        const list = Globals.enemies.slice();

        // Nobody near: they all wander
        p.x = -1000; p.y = -1000;
        const from = list.map(e => [e.x, e.y]);
        for (let i = 0; i < 120; i++) E.updateEnemies();
        const still = list.filter((e, i) => Math.hypot(e.x - from[i][0], e.y - from[i][1]) < 2).length;

        // Right next to each one, in the open: it gets away
        const caught = [];
        for (const e of list) {
            e.x = 400; e.y = 300; p.x = 380; p.y = 300;
            for (let i = 0; i < 60; i++) E.updateEnemies();
            if (dist(e) < 80) caught.push(e.displayInfo);
        }

        // However long they run, they stay below the header and inside the room
        let out = 0;
        for (let i = 0; i < 3000; i++) {
            p.x = 400 + Math.cos(i / 50) * 350; p.y = 300 + Math.sin(i / 70) * 250;
            E.updateEnemies();
            out += list.filter(e => e.x < 20 || e.x > 780 || e.y < e.topEdge || e.y > e.bottomEdge).length;
        }
        return { count: list.length, still, caught, out };
    });
    expect(r).toEqual({ count: 5, still: 0, caught: [], out: 0 });
});

test('every variant has its own trophy, at its own size, with its own counter', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 4);
    const variants = ['small', 'speedy', 'medium', 'gunner', 'turret', 'large', 'massive', 'mega'];
    const { trophies } = await enterTrophyRoom(page, Object.fromEntries(variants.map((v, i) => [`grunt circle_${v}_square`, i + 1])));
    const by = Object.fromEntries(trophies.map(t => [t.detail.split(' ')[0], t]));
    expect(variants.map(v => by[v].kills)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const sizes = ['small', 'speedy', 'medium', 'large', 'massive', 'mega'].map(v => by[v].size);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(new Set(sizes).size).toBe(6);
    // They are the size you fought them at, the mega one too...
    expect(sizes).toEqual([12.5, 18.75, 25, 37.5, 50, 150]);
    // ...and stay that size when the room is packed
    const all = await page.evaluate(async () => {
        const T = await import('/assets/js/modules/Trophies.js');
        return Object.fromEntries(T.buildTrophyCatalog().map(s => [s.kind === 'normal' ? s.id : `${s.id}_normal_${s.shape}`, 3]));
    });
    const packed = (await enterTrophyRoom(page, all, { ghost: 1 })).trophies;
    expect(packed.length).toBeGreaterThan(100);
    const grunts = packed.filter(t => t.info.startsWith('grunt') && / ?mega/.test(`${t.info} ${t.detail}`));
    expect(grunts.length).toBeGreaterThan(0);
    expect(grunts.every(t => t.size === 150)).toBe(true);
});

test('boss trophies show off their attacks, and nothing hurts you in the trophy room', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 4);
    await page.waitForFunction(async () => !(await import('/assets/js/modules/Globals.js')).Globals.isGameStarting);
    const bosses = ['boss2', 'boss3', 'boss4', 'boss5', 'boss6', 'boss8', 'boss10', 'apprentice', 'hopper', 'double', 'prickles'];
    await enterTrophyRoom(page, Object.fromEntries(bosses.map(b => [`${b}_normal_circle`, 1])));
    const r = await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const { updateEnemies } = await import('/assets/js/modules/Enemies.js');
        const W = await import('/assets/js/modules/Weapons.js');
        const { takeDamage } = await import('/assets/js/modules/Entities.js');
        const { drawBombs } = await import('/assets/js/modules/Bombs.js');
        const { isRoomLocked } = await import('/assets/js/modules/Rooms.js');
        const p = G.player, hp = p.hp, start = G.enemies.length, trophies = G.enemies.filter(e => e.isStatDisplay), sizes = trophies.map(e => e.size);
        G.gameState = -1; // step by hand, at two minutes' worth of frames
        G.bombs = []; G.bullets = []; G.bossIntroEndTime = 0;
        p.invuln = false; if (p.shield) p.shield.active = false;
        const real = Date.now; let now = real();
        Date.now = () => now;
        const moves = new Set(); let poops = 0, shots = 0, out = 0, blasts = 0;
        for (let i = 0; i < 7200; i++) {
            now += 16;
            p.invulnUntil = 0;
            p.x = 400 + Math.cos(i / 200) * 250; p.y = 320 + Math.sin(i / 140) * 180;
            updateEnemies(); W.updateBulletsAndShards([]); drawBombs({});
            trophies.forEach(e => { if (e.act?.step === 'go') moves.add(`${e.act.move.type}`); if (e.x < 10 || e.x > 790 || e.y < e.topEdge - 1 || e.y > e.bottomEdge + 1) out++; });
            poops = Math.max(poops, G.bombs.filter(b => b.fromBoss).length);
            blasts += G.bombs.filter(b => b.exploding).length;
            shots = Math.max(shots, G.bullets.length);
        }
        Date.now = real;
        const parts = G.enemies.filter(e => e.onShow).length;
        G.enemies.push({ type: 'ghost', x: p.x, y: p.y, size: 50, damage: 1000, hp: 2000, speed: 0, moveType: 'static' });
        updateEnemies();
        takeDamage(5);
        return {
            lost: hp - p.hp, grew: G.enemies.length - 1 - start, resized: trophies.some((e, i) => e.size !== sizes[i]), parts, out,
            moves: [...moves].sort(), poops: poops > 0, blasts: blasts > 0, shots: shots > 0, locked: isRoomLocked(),
            pits: (G.roomData.obstacles || []).length,
        };
    });
    expect(r).toEqual({
        lost: 0, grew: 0, resized: false, parts: 7, out: 0, // (guns, arms and legs; no shield rings: they looked like minions)
        moves: ['bigGun', 'charge', 'echo', 'leap', 'ring'], poops: true, blasts: true, shots: true, locked: false, pits: 0,
    });
    expect(errors).toEqual([]);
});
