const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

// Generate a level many times and look at the normal rooms it makes
async function sampleRooms(page, runs) {
    return page.evaluate(async (runs) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel, roomDistances } = await import('/assets/js/modules/Level.js');
        const dirs = [{ dx: 0, dy: -1 }, { dx: 0, dy: 1 }, { dx: -1, dy: 0 }, { dx: 1, dy: 0 }];
        const rooms = [];
        for (let i = 0; i < runs; i++) {
            generateLevel(Globals.gameData.NoRooms);
            const coords = Object.keys(Globals.levelMap);
            const dist = roomDistances(coords, dirs);
            const maxD = Math.max(...Object.values(dist));
            coords.forEach(c => {
                const r = Globals.levelMap[c].roomData;
                if (r._type && r._type !== 'normal') return;
                if (c === '0,0' || r.isBoss || r.isSecret) return;
                rooms.push({ id: r.templateId, hardness: r.hardness, w: r.width, h: r.height, depth: dist[c] / maxD, obstacles: r.obstacles || [], layout: r.layout, doors: r.doors });
            });
        }
        return { rooms, roomSizes: Globals.gameData.roomSizes };
    }, runs);
}

test('Level 5 rooms come in several sizes, with layouts that keep the doors clear', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const { rooms } = await sampleRooms(page, 60);
    const sizes = new Set(rooms.map(r => `${r.w}x${r.h}`));
    const layouts = new Set(rooms.map(r => r.layout).filter(Boolean));
    expect(sizes.size).toBeGreaterThan(5);
    expect(layouts.size).toBeGreaterThan(4);

    // Nothing may sit in front of a door or in the middle of the room
    const LANE = 70, DEPTH = 130;
    const blocked = [];
    rooms.forEach(r => {
        const { w, h } = r;
        const lanes = [
            [w / 2 - LANE / 2, 0, LANE, DEPTH], [w / 2 - LANE / 2, h - DEPTH, LANE, DEPTH],
            [0, h / 2 - LANE / 2, DEPTH, LANE], [w - DEPTH, h / 2 - LANE / 2, DEPTH, LANE],
            [w / 2 - 30, h / 2 - 30, 60, 60],
        ];
        if (!r.layout) return; // hand-made grid rooms are checked by walking them (layouts.spec.js)
        r.obstacles.forEach(o => {
            if (lanes.some(([x, y, lw, lh]) => o.x < x + lw && o.x + o.w > x && o.y < y + lh && o.y + o.h > y)) blocked.push({ layout: r.layout, w, h, o });
        });
    });
    expect(blocked).toEqual([]);
});

test('harder rooms turn up deeper into Level 5, and rooms rarely repeat', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const { rooms } = await sampleRooms(page, 150);
    const avg = list => list.reduce((a, r) => a + (r.hardness || 0), 0) / list.length;
    const near = rooms.filter(r => r.depth <= 0.4), far = rooms.filter(r => r.depth >= 0.7);
    expect(avg(far)).toBeGreaterThan(avg(near));

    // The same room shouldn't show up over and over in one level
    const perLevel = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        let total = 0;
        for (let i = 0; i < 50; i++) {
            generateLevel(Globals.gameData.NoRooms);
            const counts = {};
            Object.values(Globals.levelMap).forEach(e => {
                const r = e.roomData;
                if (r._type && r._type !== 'normal') return;
                if (r.isBoss || r.isSecret || !r.templateId || r.templateId === 'start') return;
                counts[r.templateId] = (counts[r.templateId] || 0) + 1;
            });
            total += Math.max(...Object.values(counts), 0);
        }
        return total / 50; // average count of the most repeated room in a level
    });
    expect(perLevel).toBeLessThan(3.5);
});

test('turret rooms keep their layout when they change size', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { applySizeVariant } = await import('/assets/js/modules/Level.js');
        const tmpl = { width: 500, height: 500, sizes: [[1000, 250]], enemies: [{ type: 'tank', moveType: { type: 'static', x: 400, y: 100 } }] };
        const out = [];
        for (let i = 0; i < 20; i++) {
            const room = JSON.parse(JSON.stringify(tmpl));
            applySizeVariant(room, tmpl);
            out.push([room.width, room.height, room.enemies[0].moveType.x, room.enemies[0].moveType.y]);
        }
        // A room with fixed positions and no "sizes" list keeps its own size
        const fixed = { width: 500, height: 500, enemies: [{ moveType: { x: 400, y: 100 } }] };
        const kept = applySizeVariant(JSON.parse(JSON.stringify(fixed)), fixed);
        return { out, kept: [kept.width, kept.height] };
    });
    expect(r.out.some(([w]) => w === 1000)).toBe(true);
    r.out.forEach(([w, h, x, y]) => {
        if (w === 1000) expect([h, x, y]).toEqual([250, 800, 50]);
        else expect([w, h, x, y]).toEqual([500, 500, 400, 100]);
    });
    expect(r.kept).toEqual([500, 500]);
});

test('walls stop the player and bullets, bombs break crates, and a pit costs 1 health and puts you back clear of it, and can\'t hurt again for a few seconds', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await page.waitForTimeout(2300); // room freeze
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const W = await import('/assets/js/modules/Weapons.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        const p = Globals.player;
        Globals.enemies = [];
        Globals.roomData.obstacles = [
            { type: 'wall', x: 300, y: 250, w: 40, h: 100 },
            { type: 'crate', x: 600, y: 100, w: 40, h: 40 },
            { type: 'pit', x: 100, y: 450, w: 80, h: 80 },
        ];

        // Walk right into the wall
        p.x = 240; p.y = 300; p.vx = 0; p.vy = 0;
        Globals.keys['KeyD'] = true;
        await new Promise(res => setTimeout(res, 600));
        Globals.keys['KeyD'] = false;
        const stoppedAt = p.x;

        // Shoot the wall
        Globals.bullets = [];
        p.x = 100; p.y = 100;
        W.spawnBullet(250, 300, 6, 0, Globals.gun, 'player');
        const b = Globals.bullets[Globals.bullets.length - 1];
        b.hasLeftPlayer = true;
        let flewInto = false;
        for (let i = 0; i < 20 && Globals.bullets.includes(b); i++) { W.updateBulletsAndShards([]); if (b.x > 280) flewInto = true; }
        const bulletGone = !Globals.bullets.includes(b) && b.x < 345;

        // Blast the crate
        const broke = O.blastObstacles(620, 160, 80);

        // Step into the pit
        p.invulnUntil = 0; p.invuln = false;
        const hp0 = p.hp + (p.shield?.hp || 0);
        p.x = 140; p.y = 380; O.updateObstacles(); // stood clear of the pit (top at 450)
        p.x = 140; p.y = 490;
        O.updateObstacles();
        const pitClear = !O.isBlocked(p.x, p.y, p.size + 20, 'enemy');
        const hp2 = p.hp + (p.shield?.hp || 0);
        p.x = 140; p.y = 490; O.updateObstacles(); // straight back in: put back out, but no harm
        const again = hp2 - (p.hp + (p.shield?.hp || 0));
        const backOut = p.y === 380;
        p.pitSafeUntil = p.invulnUntil = Date.now() - 1; // a few seconds later: it hurts again
        p.x = 140; p.y = 490; O.updateObstacles();
        const later = hp2 - (p.hp + (p.shield?.hp || 0));

        return { stoppedAt, bulletGone, broke, crates: O.getObstacles().filter(o => o.type === 'crate').length, hurt: hp0 - hp2, outOfPit: p.y, pitClear, again, backOut, later };
    });
    expect(r.stoppedAt).toBeLessThan(300 - 10);
    expect(r.stoppedAt).toBeGreaterThan(250);
    expect(r.bulletGone).toBe(true);
    expect(r.broke).toBe(1);
    expect(r.crates).toBe(0);
    expect(r.hurt).toBe(1);
    expect(r.outOfPit).toBe(380);
    expect(r.pitClear).toBe(true);
    expect(r.again).toBe(0);
    expect(r.backOut).toBe(true);
    expect(r.later).toBe(1);
});

test('enemies spawned inside a wall are moved out of it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        Globals.roomData.obstacles = [{ type: 'wall', x: 200, y: 200, w: 200, h: 200 }];
        const en = { type: 'grunt', x: 300, y: 300, size: 20 };
        O.relocateOutOfObstacles([en]);
        return O.isBlocked(en.x, en.y, 20, 'enemy');
    });
    expect(r).toBe(false);
});

test('walking the golden path of Level 6 with layouts: no errors, nobody stuck in a wall', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 6);
    const stuck = [];
    const path = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.goldenPath.slice(0, 6));
    for (let i = 1; i < path.length; i++) {
        const r = await page.evaluate(async ([from, to]) => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const R = await import('/assets/js/modules/Rooms.js');
            const O = await import('/assets/js/modules/Obstacles.js');
            const [fx, fy] = from.split(',').map(Number), [tx, ty] = to.split(',').map(Number);
            Globals.enemies = [];
            R.changeRoom(tx - fx, ty - fy);
            await new Promise(res => setTimeout(res, 2600)); // freeze, then let enemies move
            const bad = Globals.enemies.filter(en => !en.isDead && en.type !== 'ghost' && O.isBlocked(en.x, en.y, (en.size || 15) * 0.5, 'enemy'));
            const p = Globals.player;
            return { layout: Globals.roomData.layout, bad: bad.length, playerStuck: O.isBlocked(p.x, p.y, p.size * 0.5, 'player') };
        }, [path[i - 1], path[i]]);
        if (r.bad || r.playerStuck) stuck.push(r);
    }
    expect(stuck).toEqual([]);
    expect(errors).toEqual([]);
});

test('square enemies keep their corners out of walls', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await page.waitForTimeout(2300); // room freeze
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const wall = { type: 'wall', x: 400, y: 100, w: 100, h: 150 };
        Globals.roomData.obstacles = [wall];
        Globals.enemies = [];
        Globals.bombs = [];
        E.spawnEnemyAt('grunt', 300, 330, { shape: 'square', size: 60, speed: 3, hp: 1000 });
        const en = Globals.enemies[0];
        const p = Globals.player;
        p.hp = 99;
        let worst = 0, travelled = 0;
        const end = Date.now() + 2500;
        while (Date.now() < end) {
            // Keep the player on the far side of the corner, so the enemy rubs along the wall
            p.x = 560; p.y = 150; p.invulnUntil = Date.now() + 1000;
            await new Promise(res => requestAnimationFrame(res));
            const ox = Math.min(en.x + en.size, wall.x + wall.w) - Math.max(en.x - en.size, wall.x);
            const oy = Math.min(en.y + en.size, wall.y + wall.h) - Math.max(en.y - en.size, wall.y);
            worst = Math.max(worst, Math.min(ox, oy));
            travelled = Math.max(travelled, Math.hypot(en.x - 300, en.y - 330));
        }
        return { worst, travelled };
    });
    expect(r.travelled).toBeGreaterThan(50);
    expect(r.worst).toBeLessThanOrEqual(0.01);
});

test('rooms with an enemy too big for the gaps stay open', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const { rooms } = await sampleRooms(page, 100);
    const big = rooms.filter(r => /mega_/.test(r.id));
    expect(big.length).toBeGreaterThan(10);
    expect(big.filter(r => r.obstacles.length)).toEqual([]);
    expect(rooms.some(r => r.obstacles.length)).toBe(true);
});
