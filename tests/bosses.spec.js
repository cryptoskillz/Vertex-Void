// The bosses' moves, parts, phases and bombs (Bosses.js)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// Walk to the level's boss and wait until the fight is on
async function fight(page, level, id) {
    const errors = await openGame(page);
    await playLevel(page, level);
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isGameStarting; });
    await page.evaluate(async id => {
        const at = p => import(`/assets/js/modules/${p}.js`);
        const { Globals: G } = await at('Globals'), R = await at('Rooms');
        G.player.invuln = true;
        G.goldenPath.slice(1).forEach(to => { const [x, y] = to.split(',').map(Number); R.changeRoom(x - G.player.roomX, y - G.player.roomY); });
        Object.assign(G.player, { x: 200, y: 450 });
        G.player.hp = G.player.maxHp = 1000;
        window.B = {
            G, Bosses: await at('Bosses'),
            boss: () => G.enemies.find(e => e.templateId === id && e.type === 'boss' && !e.isDead),
            all: () => G.enemies.filter(e => e.type === 'boss' && !e.isDead),
            parts: p => G.enemies.filter(e => e.part === p && !e.isDead),
            doing: (type, step) => { const a = B.boss()?.act; return a?.step === step && (!type || a.move?.type === type); },
        };
    }, id);
    await page.waitForFunction(() => B.boss() && !B.boss().frozen && Date.now() > B.G.bossIntroEndTime, null, { timeout: 10000 });
    return errors;
}

test('Boss 2 is too scared to fight: it runs from you, never hurts you, and a shove beats it without a gun', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await fight(page, 2, 'boss2');
    const r = await page.evaluate(async () => {
        const p = B.G.player, b = B.boss();
        Object.assign(p, { x: 400, y: 300 });
        Object.assign(b, { x: 460, y: 300 });
        const start = Math.hypot(b.x - p.x, b.y - p.y);
        await new Promise(r => setTimeout(r, 600));
        const ran = Math.hypot(b.x - p.x, b.y - p.y) - start;
        // Stand on it: it gets hurt, you don't
        p.invuln = false; p.invulnUntil = 0;
        const hp = p.hp, was = b.hp;
        // Each shove lands: a squeal and a bump of the screen (which the pad rumbles with)
        const { SFX } = await import('/assets/js/modules/Audio.js');
        let squeals = 0, shook = 0;
        const yelp = SFX.yelp; SFX.yelp = (...a) => { squeals++; return yelp(...a); };
        const watch = setInterval(() => { if (B.G.screenShake.endAt > Date.now() && B.G.screenShake.power > 0) shook++; }, 30);
        Object.assign(p, { x: b.x + 10, y: b.y });
        await new Promise(r => setTimeout(r, 700));
        clearInterval(watch); SFX.yelp = yelp;
        p.invuln = true;
        return { ran, lost: hp - p.hp, dealt: was - b.hp, moves: b.moves.length, attacked: !!b.act?.move, squeals, shook: shook > 0 };
    });
    expect(r.ran).toBeGreaterThan(0);
    expect(r.lost).toBe(0);
    expect(r.dealt).toBeGreaterThan(1);
    expect(r.moves).toBe(0);
    expect(r.attacked).toBe(false);
    expect(r.squeals).toBeGreaterThan(1);
    expect(r.shook).toBe(true);
    expect(errors).toEqual([]);
});

test('Boss 3 charges until it hits the wall, and that dazes it', async ({ page }) => {
    const errors = await fight(page, 3, 'boss3');
    await page.waitForFunction(() => B.doing('charge', 'go'), null, { timeout: 10000 });
    await page.waitForFunction(() => B.doing(null, 'stun'), null, { timeout: 5000 });
    const gap = await page.evaluate(() => { const b = B.boss(), c = B.G.canvas; return Math.min(b.x, b.y, c.width - b.x, c.height - b.y) - b.size; });
    expect(gap).toBeLessThan(25);
    expect(errors).toEqual([]);
});

test('Boss 4 poops bombs that only hurt it when you set them off, splits twice, and is beaten with its last piece', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await fight(page, 4, 'boss4');
    await page.waitForFunction(() => B.G.bombs.some(b => b.fromBoss), null, { timeout: 5000 });
    const blast = setOff => page.evaluate(async setOff => {
        const b = B.boss(), hp = b.hp;
        B.G.bombs = B.G.bombs.filter(x => x.fromBoss).slice(0, 1);
        const bomb = B.G.bombs[0];
        Object.assign(bomb, { x: b.x, y: b.y });
        if (setOff) B.G.bullets.push({ x: b.x, y: b.y, vx: 0, vy: 0, size: 5, damage: 0.001, life: 10, ownerType: 'player' });
        else bomb.explodeAt = 0;
        await new Promise(r => setTimeout(r, 300));
        return hp - b.hp;
    }, setOff);
    expect(await blast(false)).toBe(0);
    await page.waitForFunction(() => B.G.bombs.some(b => b.fromBoss && !b.exploding), null, { timeout: 5000 });
    expect(await blast(true)).toBeGreaterThan(0.9);

    // However often it is hit, it never gets angry (that made it far too fast)
    const calm = await page.evaluate(async () => {
        const b = B.boss(), speed = b.speed;
        for (let i = 0; i < 100; i++) B.G.bullets.push({ x: b.x, y: b.y, vx: 0, vy: 0, size: 5, damage: 0.0001, life: 10, ownerType: 'player' });
        await new Promise(r => setTimeout(r, 500));
        return [b.mode === 'angry', b.speed === speed, B.G.bullets.filter(x => x.ownerType === 'player').length < 100];
    });
    expect(calm).toEqual([false, true, true]);

    for (const n of [2, 4]) {
        await page.evaluate(() => B.all().forEach(b => { b.hp = b.maxHp * 0.4; }));
        await expect.poll(() => page.evaluate(() => B.all().length)).toBe(n);
        await page.waitForFunction(() => B.all().every(b => !b.frozen));
    }
    const kills = await page.evaluate(() => { B.all().slice(1).forEach(b => { b.hp = 0; }); return B.G.bossKilled; });
    expect(kills).toBe(false);
    await expect.poll(() => page.evaluate(() => B.all().length)).toBe(1);
    expect(await page.evaluate(() => [B.G.bossKilled, B.G.portal.active])).toEqual([false, false]);
    await page.evaluate(() => { B.all()[0].hp = 0; });
    await expect.poll(() => page.evaluate(() => [B.G.bossKilled, B.G.portal.active])).toEqual([true, true]);
    expect(errors).toEqual([]);
});

test('a boss killed by a bomb still counts as beaten', async ({ page }) => {
    const errors = await fight(page, 3, 'boss3');
    await page.evaluate(() => {
        const b = B.boss();
        b.hp = 1;
        B.G.bombs.push({ x: b.x, y: b.y, vx: 0, vy: 0, baseR: 15, maxR: 100, damage: 5, explodeAt: 0, explosionDuration: 300, color: 'white', explosionColour: 'red' });
    });
    await expect.poll(() => page.evaluate(() => [B.G.bossKilled, B.G.portal.active])).toEqual([true, true]);
    expect(errors).toEqual([]);
});

test('the Guardian: shields stop bullets, grow back once at half health, and go when it does', async ({ page }) => {
    const errors = await fight(page, 5, 'boss5');
    expect(await page.evaluate(() => B.parts('shield').length)).toBe(8);
    // Shots from outside, all the way round
    const hp = await page.evaluate(async () => {
        const b = B.boss();
        for (let i = 0; i < 24; i++) {
            const a = i * Math.PI / 12;
            B.G.bullets.push({ x: b.x + Math.cos(a) * 160, y: b.y + Math.sin(a) * 160, vx: -Math.cos(a) * 5, vy: -Math.sin(a) * 5, size: 10, damage: 0.01, life: 60, ownerType: 'player', hasLeftPlayer: true, passThroughPlayer: true });
        }
        await new Promise(r => setTimeout(r, 900));
        return b.hp / b.maxHp;
    });
    expect(hp).toBe(1);
    await page.evaluate(() => { B.parts('shield').slice(0, 5).forEach(s => { s.hp = 0; }); });
    await expect.poll(() => page.evaluate(() => B.parts('shield').length)).toBe(3);
    await page.evaluate(() => { B.boss().hp = B.boss().maxHp * 0.4; });
    await expect.poll(() => page.evaluate(() => B.parts('shield').length)).toBe(8);
    await page.evaluate(() => { B.boss().hp = 0; });
    await expect.poll(() => page.evaluate(() => [B.parts('shield').length, B.G.portal.active])).toEqual([0, true]);
    expect(errors).toEqual([]);
});

test('Echo runs along your path, then hides among fakes that trace it too and vanish with it', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await fight(page, 6, 'boss6');
    await page.evaluate(() => { let d = 4; window.walk = setInterval(() => { const p = B.G.player; p.x += d; if (p.x > 600 || p.x < 150) d = -d; }, 16); });
    await page.waitForFunction(() => B.doing('echo', 'windup'), null, { timeout: 8000 });
    const path = await page.evaluate(() => { const a = B.boss().act; return { n: a.path.length, end: a.path.at(-1) }; });
    expect(path.n).toBeGreaterThan(20);
    await page.waitForFunction(() => B.doing(null, 'stun'), null, { timeout: 8000 });
    expect(await page.evaluate(() => [B.boss().x, B.boss().y])).toEqual([path.end.x, path.end.y]);
    await page.evaluate(() => { clearInterval(walk); B.boss().hp = B.boss().maxHp * 0.5; });
    const fakes = () => page.evaluate(() => B.G.enemies.filter(e => e.decoy && !e.isDead).length);
    await page.waitForFunction(() => B.G.enemies.filter(e => e.decoy && !e.isDead).length === 3, null, { timeout: 8000 }); // (they pop when they touch you)
    expect(await page.evaluate(() => B.all().length)).toBe(1);

    // All four echoes trace your path: the fakes hold still, then follow it one behind the other to its end
    await page.evaluate(() => { let d = 4; window.walk = setInterval(() => { const p = B.G.player; p.x += d; if (p.x > 600 || p.x < 150) d = -d; }, 16); });
    await page.waitForFunction(() => B.doing('echo', 'windup') && B.G.enemies.some(e => e.decoy && !e.isDead), null, { timeout: 20000 }); // (some may have popped on you)
    const traced = await page.evaluate(() => B.G.enemies.filter(e => e.decoy && !e.isDead).map(e => ({ step: e.act?.step, n: e.act?.path.length, wait: e.act?.wait, end: e.act?.path.at(-1) })));
    expect(traced.every(t => t.step === 'trace')).toBe(true);
    expect(new Set(traced.map(t => t.wait)).size).toBe(traced.length);
    const end = await page.evaluate(() => B.boss().act.path.at(-1));
    traced.forEach(t => { expect(t.n).toBeGreaterThan(10); expect(t.end).toEqual(end); });
    await page.evaluate(() => clearInterval(walk));
    await page.waitForFunction(() => B.doing(null, 'stun'), null, { timeout: 10000 });
    const after = await page.evaluate(() => B.G.enemies.filter(e => e.decoy && !e.isDead).map(e => ({ act: e.act ?? null, x: e.x, y: e.y })));
    after.forEach(d => { expect(d.act).toBeNull(); expect(Math.hypot(d.x - end.x, d.y - end.y)).toBeLessThan(1); });

    await page.evaluate(() => { B.boss().hp = 0; });
    await expect.poll(async () => [await fakes(), await page.evaluate(() => B.G.portal.active)]).toEqual([0, true]);
    expect(errors).toEqual([]);
});

test('the Keystone: the BIG GUN locks on, hurts and blows a hole in the floor; shot off, it fights without it', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await fight(page, 8, 'boss8');
    await page.waitForFunction(() => B.doing('bigGun', 'windup') && B.boss().act.lock, null, { timeout: 8000 });
    const before = await page.evaluate(() => { const p = B.G.player; p.invuln = false; p.invulnUntil = 0; p.shield && (p.shield.active = false); return p.hp; });
    await expect.poll(() => page.evaluate(() => B.G.player.hp), { timeout: 4000 }).toBeLessThanOrEqual(before - 2);
    await page.evaluate(() => { B.G.player.invuln = true; });
    await expect.poll(() => page.evaluate(() => (B.G.roomData.obstacles || []).filter(o => o.boss).length)).toBe(1);

    // Holes never block a door, the portal or each other, however many it tries to make
    let centre;
    const holes = await page.evaluate(() => {
        for (let i = 0; i < 500; i++) B.Bosses.makePit(Math.random() * B.G.canvas.width, Math.random() * B.G.canvas.height, 80, 6);
        return { list: B.G.roomData.obstacles.map(o => [o.x, o.y, o.w]), cx: B.G.canvas.width / 2, cy: B.G.canvas.height / 2 };
    }).then(r => { centre = r; return r.list; });
    expect(holes.length).toBeLessThanOrEqual(6);
    holes.forEach(([x, y, w], i) => {
        expect(Math.max(Math.abs(x + w / 2 - centre.cx), Math.abs(y + w / 2 - centre.cy))).toBeGreaterThan(w / 2 + 50); // clear of the portal
        holes.slice(i + 1).forEach(([x2, y2]) => expect(Math.max(Math.abs(x - x2), Math.abs(y - y2))).toBeGreaterThanOrEqual(w + 50));
    });

    await page.evaluate(() => B.parts('gun').forEach(g => { g.hp = 0; }));
    await page.waitForFunction(() => B.doing('leap', 'windup'), null, { timeout: 8000 });
    expect(await page.evaluate(() => B.parts('gun').length)).toBe(0);

    // A new go at the level has its floor back
    await playLevel(page, 8);
    expect(await page.evaluate(() => Object.values(B.G.levelMap).flatMap(r => r.roomData?.obstacles || []).filter(o => o.boss).length)).toBe(0);
    expect(errors).toEqual([]);
});

test('the Elder Warden fires your bullets: as many, with your wall bounce, and they hurt you (plain Halo, Echo and Echo Snr do not copy)', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const En = await import('/assets/js/modules/Enemies.js');
        Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), number: 3, spreadRate: 0.3, wallBounce: true, speed: 6 };
        Globals.player.invuln = true;
        Globals.bossIntroEndTime = 0;
        Globals.roomFreezeUntil = 0;
        Globals.bullets = [];
        Globals.enemies = En.spawnGroup({ type: 'halosnr', count: 1, moveType: { x: 640, y: 200 } }, 0);
        Object.assign(Globals.player, { x: 640, y: 450 });
        const t = Date.now();
        while (Date.now() - t < 5000 && Globals.bullets.filter(b => b.ownerType === 'enemy').length < 3) await new Promise(r => setTimeout(r, 50));
        const shots = Globals.bullets.filter(b => b.ownerType === 'enemy');
        return { name: Globals.enemies[0].name, shots: shots.length >= 3, bounce: shots.every(b => b.wallBounce), hurt: shots.every(b => b.canDamagePlayer), echoCopies: !!Globals.enemyTemplates?.boss6?.copiesYourGun, snrCopies: !!Globals.enemyTemplates?.boss11?.copiesYourGun, haloCopies: !!Globals.enemyTemplates?.boss5?.copiesYourGun, haloGun: Globals.enemyTemplates?.boss5?.gun || '' };
    });
    expect(r).toEqual({ name: 'Halo, the Elder Warden', shots: true, bounce: true, hurt: true, echoCopies: false, snrCopies: false, haloCopies: false, haloGun: '' });
});

test('Halo, the Elder Warden (level file 11): two rings turning opposite ways, and she copies your gun', async ({ page }) => {
    await fight(page, 11, 'halosnr');
    await page.waitForTimeout(400);
    const r = await page.evaluate(async () => {
        const b = B.boss(), shields = B.parts('shield');
        const inner = shields.filter(p => !p.ring), outer = shields.filter(p => p.ring === 1);
        const angle = p => Math.atan2(p.y - b.y, p.x - b.x);
        const a0 = [angle(inner[0]), angle(outer[0])];
        await new Promise(r => setTimeout(r, 400));
        const a1 = [angle(inner[0]), angle(outer[0])];
        const turned = a1.map((a, i) => Math.sign(Math.atan2(Math.sin(a - a0[i]), Math.cos(a - a0[i]))));
        const dist = p => Math.round(Math.hypot(p.x - b.x, p.y - b.y));
        return { name: b.name, inner: inner.length, outer: outer.length, radii: [dist(inner[0]), dist(outer[0])], opposite: turned[0] === -turned[1] && turned[0] !== 0, copies: !!b.copiesYourGun };
    });
    expect(r).toEqual({ name: 'Halo, the Elder Warden', inner: 8, outer: 10, radii: [88, 130], opposite: true, copies: true });
});

test('Vertigo, the Room Twister (level file 12): warns, then twists the room, a new twist each time; the room lets go when it dies', async ({ page }) => {
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const Rm = await import('/assets/js/modules/RoomModifiers.js');
        const b = B.boss();
        b.twistIn = 1600; b.twistWarned = false;
        const twists = [];
        for (let i = 0; i < 3; i++) {
            const t = Date.now();
            // (between twists the last one eases off and the room is plain for a moment)
            while (Date.now() - t < 5000 && [null, twists[twists.length - 1] ?? null].includes(Rm.roomModifier())) await new Promise(r => setTimeout(r, 50));
            twists.push(Rm.roomModifier());
            b.twistIn = 200; b.twistWarned = false;
        }
        const allowed = twists.every(t => B.Bosses.twistsOf(b).includes(t) || ['seasick', 'blizzard'].includes(t));
        const changed = twists[0] !== twists[1] && twists[1] !== twists[2];
        b.hp = 0;
        await new Promise(r => setTimeout(r, 300));
        return { twists: twists.length, allowed, changed, safe: twists.every(t => !['shrink', 'spiral', 'scroll'].includes(t)), after: Rm.roomModifier(), name: b.name };
    });
    expect(r).toEqual({ twists: 3, allowed: true, changed: true, safe: true, after: null, name: 'Vertigo, the Room Twister' });
    expect(errors).toEqual([]);
});

test('the new levels sit between the special ones: no two special levels back to back', async ({ page }) => {
    await openGame(page);
    const chain = await page.evaluate(async () => {
        const get = u => fetch('/' + u.replace(/^\//, '')).then(r => r.json());
        const out = [];
        for (let path = 'json/levels/0.json', n = 0; n < 20; n++) {
            const lv = await get(path), boss = await get(lv.bossRoom || lv.startRoom); // (level 0 is its own boss room)
            out.push({ file: path.match(/(\d+)\.json/)[1], name: lv.name, special: !!lv.type || lv.modifierChance === 1 || !!boss.rush, boss: boss.boss?.split('/').pop().replace('.json', '') || (boss.rush ? 'rush' : null), room: boss.name });
            if (!boss.nextLevel || out.some(o => boss.nextLevel.endsWith(`/${o.file}.json`))) break;
            path = boss.nextLevel;
        }
        return out;
    });
    expect(chain.map(l => l.file)).toEqual(['0', '1', '2', '3', '4', '5', '6', '11', '7', '12', '8', '13', '9', '10']);
    expect(chain.filter((l, i) => l.special && chain[i + 1]?.special)).toEqual([]);
    expect(chain.find(l => l.file === '11').boss).toBe('halosnr');
    expect(chain.find(l => l.file === '12').boss).toBe('twister');
    expect(chain.find(l => l.file === '13').boss).toBe('boss11');
    expect(chain.find(l => l.file === '7').room).toBe('Ghost Break');
});

test('Vertigo hides in a little room of four walls (always turning one to face you), then pits and spikes come up in the floor', async ({ page }) => {
    test.setTimeout(60000);
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const W = await import('/assets/js/modules/Weapons.js');
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const b = B.boss(), p = B.G.player;
        b.twistIn = 1e9; b.speed = 0; b.moves = null; // keep still, no twists, for the test
        Object.assign(b, { x: 640, y: 360 });
        Object.assign(p, { x: 300, y: 360 });
        b.hp = b.maxHp * 0.6;
        await wait(300);
        const walls = () => B.parts('wall');
        const out = { walls: walls().length, walledIn: !!b.walledIn };
        // A shot straight at it (inside the box) does nothing
        const hp = b.hp;
        W.spawnBullet(b.x, b.y, 0, 0, B.G.gun, 'player');
        await wait(150);
        out.hurtInBox = hp - b.hp;
        // The wall between you is the one facing you; break it and it turns another one round
        const facing = () => walls().reduce((best, w) => Math.hypot(w.x - p.x, w.y - p.y) < Math.hypot(best.x - p.x, best.y - p.y) ? w : best);
        const first = facing();
        out.firstInWay = Math.abs(first.y - p.y) < 10 && first.x < b.x;
        first.hp = 0;
        await wait(1500);
        const next = facing();
        out.turned = next !== first && Math.abs(next.y - p.y) < 10 && next.x < b.x;
        walls().forEach(w => { w.hp = 0; });
        await wait(400);
        out.boxDown = !!b.boxDown && !b.walledIn;
        out.hazards = !!b.hazards;
        const hp2 = b.hp;
        W.spawnBullet(b.x, b.y, 0, 0, B.G.gun, 'player');
        await wait(150);
        out.hurtAfter = hp2 - b.hp > 0;
        // The floor goes: a spot is marked first (never where you stand), then a pit or spikes come up there
        b.hazardIn = 0;
        const { getObstacles } = await import('/assets/js/modules/Obstacles.js');
        const floor = () => getObstacles().filter(o => o.boss);
        let mark = null;
        for (let i = 0; i < 40 && !mark; i++) { await wait(50); mark = b.hazardMark && { ...b.hazardMark }; }
        out.marked = !!mark && Math.hypot(mark.x - p.x, mark.y - p.y) > 100;
        out.noneYet = floor().length === 0;
        for (let i = 0; i < 40 && !floor().length; i++) await wait(50);
        out.came = floor().length === 1 && ['pit', 'spike'].includes(floor()[0].type);
        return out;
    });
    expect(r).toEqual({ walls: 4, walledIn: true, hurtInBox: 0, firstInWay: true, turned: true, boxDown: true, hazards: true, hurtAfter: true, marked: true, noneYet: true, came: true });
    expect(errors).toEqual([]);
});

test('Vertigo resizes the room with each twist, and the room goes back to its own size when it dies', async ({ page }) => {
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const b = B.boss(), c = B.G.canvas;
        const own = [c.width, c.height];
        const sizes = [];
        for (let i = 0; i < 3; i++) {
            b.twistIn = 100; b.twistWarned = true;
            await wait(1400);
            sizes.push([c.width, c.height]);
        }
        const p = B.G.player;
        const inside = p.x > 0 && p.x < c.width && p.y > 0 && p.y < c.height;
        const allowed = sizes.every(([w, h]) => b.twister.sizes.some(s => s[0] === w && s[1] === h));
        const changed = sizes[0].join() !== own.join() && sizes[1].join() !== sizes[0].join();
        const twisted = !!B.G.roomData.bossTwist;
        b.hp = 0;
        await wait(1200);
        return { allowed, changed, inside, twisted, back: [c.width, c.height].join() === own.join() };
    });
    expect(r).toEqual({ allowed: true, changed: true, inside: true, twisted: true, back: true });
    expect(errors).toEqual([]);
});

test('a boss says a line when the fight starts and as it dies; it stays up after it has gone', async ({ page }) => {
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const lines = (await (await fetch('/json/enemies/lore/speech.json')).json()).types;
        await wait(200);
        const speech = () => B.G.floatingTexts.filter(f => f.type === 'speech').map(f => f.text);
        const entry = speech();
        const b = B.boss();
        b.hp = 0;
        await wait(700);
        const death = speech();
        return { entry: entry.length === 1 && lines.boss_entry.includes(entry[0]), death: death.length === 1 && lines.boss_death.includes(death[0]) };
    });
    expect(r).toEqual({ entry: true, death: true });
    expect(errors).toEqual([]);
});

test('"staysAngryWhenHit" keeps an angry enemy angry for good; a big enemy never starts in the wall', async ({ page }) => {
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const E = await import('/assets/js/modules/Enemies.js'), W = await import('/assets/js/modules/Weapons.js');
        const { BOUNDARY } = await import('/assets/js/modules/Constants.js');
        B.boss().hp = 0;
        await wait(300);
        B.G.enemies = B.G.enemies.filter(e => !e.isDead);
        B.G.bossKilled = false; // (a killed boss makes everyone angry for good)
        const make = (extra) => { const l = E.spawnGroup({ type: 'grunt', count: 1, x: 300, y: 300, ...extra }, 0); l.forEach(e => Object.assign(e, { angryAfterHit: 1, hp: 50, maxHp: 50 })); E.finishSpawn(l); return l[0]; };
        const keeps = make({}), calms = make({});
        keeps.staysAngryWhenHit = true; keeps.y = 200; calms.y = 450;
        await wait(1100); // (past the room's start freeze)
        [keeps, calms].forEach(e => W.spawnBullet(e.x, e.y, 0, 0, B.G.gun, 'player'));
        await wait(150);
        const out = { keeps: keeps.mode === 'angry' && keeps.angryUntil === Infinity, calms: calms.mode === 'angry' && calms.angryUntil !== Infinity };
        const big = E.spawnGroup({ type: 'grunt', count: 1, variant: 'mega', x: 25, y: 25 }, 0);
        E.finishSpawn(big);
        out.bigInside = big[0].x - big[0].size >= BOUNDARY && big[0].y - big[0].size >= BOUNDARY;
        return out;
    });
    expect(r).toEqual({ keeps: true, calms: true, bigInside: true });
    expect(errors).toEqual([]);
});

test('between Vertigo\'s twists the old one eases off while the room changes size, then the next one starts', async ({ page }) => {
    const errors = await fight(page, 12, 'twister');
    const r = await page.evaluate(async () => {
        const wait = ms => new Promise(r => setTimeout(r, ms));
        const Rm = await import('/assets/js/modules/RoomModifiers.js');
        const b = B.boss(), c = B.G.canvas;
        b.twister.twists = ['rotate']; // a first twist we can watch let go
        b.twistIn = 100; b.twistWarned = true;
        while (Rm.roomModifier() !== 'rotate') await wait(50);
        await wait(1500);
        const turned = B.G.roomTurn;
        b.twister.twists = ['rotate', 'wobble'];
        const size = [c.width, c.height].join();
        b.twistIn = 0; b.twistWarned = true;
        await wait(250);
        const during = { twist: Rm.roomModifier(), turn: B.G.roomTurn, resizing: !!B.G.roomData._resize || [c.width, c.height].join() !== size };
        await wait(1200);
        return { turned: Math.abs(turned) > 2, between: during.twist === null && during.resizing && Math.abs(during.turn) < Math.abs(turned), next: Rm.roomModifier(), upright: !B.G.roomTurn };
    });
    expect(r).toEqual({ turned: true, between: true, next: 'wobble', upright: true });
    expect(errors).toEqual([]);
});

test('Echo starts his fight with four gauntlets, one in each corner', async ({ page }) => {
    const errors = await fight(page, 6, 'boss6');
    const r = await page.evaluate(() => B.G.enemies.filter(e => e.type === 'gauntlet' && !e.isDead).map(e => [e.x < 640, e.y < 360]).sort().map(String));
    expect(r).toEqual(['false,false', 'false,true', 'true,false', 'true,true']);
    expect(errors).toEqual([]);
});
