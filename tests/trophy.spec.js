// Trophy room: collection total, kill caps, old save keys and a layout with no overlaps
const { test, expect } = require('@playwright/test');
const { openGame, loadLevel } = require('./helpers');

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
            trophies: Globals.enemies.map(e => ({ x: e.homeX, y: e.homeY, size: e.size, info: e.displayInfo, detail: e.displayDetail, kills: e.killCount, max: e.maxKills, font: e.labelFont, w: e.labelWidth, bob: e.bobAmp })),
        };
    }, { combos, types });
}

test('collection total counts every species that can spawn', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 4);
    const { total, expected } = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const T = await import('/assets/js/modules/Trophies.js');
        const tmpl = Globals.enemyTemplates;
        const cfg = Globals.gameData.enemyConfig;
        const normals = Object.values(tmpl).filter(t => !t.special).length;
        const specials = Object.values(tmpl).filter(t => t.special && !t.spawner).length; // a spawn pad isn't a creature
        return {
            total: T.buildTrophyCatalog().length,
            expected: normals * cfg.variants.length * cfg.shapes.length + specials,
        };
    });
    expect(total).toBe(expected);
    expect(total).not.toBe(112);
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

test('a full collection fits the room with no overlaps', async ({ page }) => {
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
    const boxes = trophies.map(t => ({
        x0: t.x - t.w / 2, x1: t.x + t.w / 2,
        y0: t.y - t.size - 7 - (t.detail ? 2 : 1) * t.font - t.bob, y1: t.y + t.size + t.font + 4 + t.bob,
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
    // Mega enemies are drawn small enough to fit their cell
    expect(Math.max(...trophies.map(t => t.size))).toBeLessThan(40);
    // ...and big enough to see
    expect(Math.min(...trophies.map(t => t.size))).toBeGreaterThanOrEqual(6);
}
