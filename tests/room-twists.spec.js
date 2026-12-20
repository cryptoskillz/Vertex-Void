// The last room twists: mixed twists (two at once), mirror, and scroll (RoomModifiers.js, ModifierEffects.js, Viewport.js)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp } = require('./helpers');

test.use({ viewport: { width: 1920, height: 1080 } });

// Turn the current room into a test room with this twist. Its one enemy stands still in a corner.
async function enterRoom(page, room) {
    await page.evaluate(async (room) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        Globals.canvas.width = room.width || 1280; Globals.canvas.height = room.height || 720;
        Globals.roomData = { name: 'Test', hardness: 5, doors: {}, obstacles: [], width: 1280, height: 720, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100, moveType: { type: 'static', x: 100, y: 100 } }], ...room };
        Object.assign(Globals.player, { x: 400, y: 250, roomX: 5, roomY: 5, vx: 0, vy: 0, invulnUntil: 0, invuln: false });
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.roomStartTime = Date.now() + 1e6; // no ghost
        E.spawnEnemies();
        Globals.enemies.forEach(e => { e.speed = 0; e.damage = 0; });
    }, room);
}

test('mixed twists do both of their parts, and the levels hand them out', async ({ page }) => {
    await openGame(page);
    const r = await page.evaluate(async () => {
        const M = await import('/assets/js/modules/RoomModifiers.js');
        const game = await (await fetch('/json/game.json')).json();
        const parts = n => ['ice', 'wind', 'wave', 'wobble', 'dark', 'backwards', 'mirror'].filter(p => M.modifierDoes(p, n));
        return {
            blizzard: parts('blizzard'), seasick: parts('seasick'), lost: parts('lost'), funhouse: parts('funhouse'),
            inGame: ['mirror', 'scroll', 'blizzard', 'seasick', 'lost', 'funhouse'].filter(n => game.modifiers.includes(n)),
        };
    });
    expect(r).toEqual({
        blizzard: ['ice', 'wind'], seasick: ['wave', 'wobble'], lost: ['wind', 'dark'], funhouse: ['backwards', 'mirror'],
        inGame: ['mirror', 'scroll', 'blizzard', 'seasick', 'lost', 'funhouse'],
    });
});

test('a funhouse room reverses your controls and shows your reflection; an enemy shot at the reflection hurts you', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await enterRoom(page, { modifier: 'funhouse' });
    await page.waitForTimeout(300);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/RoomModifiers.js');
        const X = await import('/assets/js/modules/ModifierEffects.js');
        const p = Globals.player, m = X.mirrorOf();
        Globals.keys = { KeyW: true };
        const up = M.moveKey('KeyW');
        Globals.keys = {};
        // An enemy shot right where the reflection is (well away from you)
        const hp = p.hp;
        p.invulnUntil = 0; // (no flashing from coming in)
        Globals.bullets.push({ x: m.x, y: m.y, vx: 0, vy: 0, size: 5, damage: 1, life: 60, canDamagePlayer: true, ownerType: 'enemy', hasLeftPlayer: true, createdAt: Date.now() });
        await new Promise(r => setTimeout(r, 200));
        return { mirroring: X.isMirroring(), m: [Math.round(m.x), Math.round(m.y)], at: [Globals.canvas.width - p.x, Globals.canvas.height - p.y], up, hurt: hp - p.hp };
    });
    expect(r.mirroring).toBe(true);
    expect(r.m).toEqual(r.at); // through the middle of the room
    expect(r.up).toBe(false); // reversed
    expect(r.hurt).toBeGreaterThan(0);
    // Beaten: no more reflection
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.enemies = []; Globals.roomData.cleared = true; });
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/ModifierEffects.js')).isMirroring())).toBe(false);
    expect(errors).toEqual([]);
});

test('a scroll room is twice the size, with more enemies, and the view follows you round it', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 8);
    await page.waitForTimeout(500);
    const made = await page.evaluate(async () => {
        const M = await import('/assets/js/modules/RoomModifiers.js');
        const room = { width: 1280, height: 720, modifier: 'scroll', enemies: [{ type: 'grunt', count: 4 }, { type: 'tank', x: 640, y: 360 }], obstacles: [{ x: 40, y: 40, w: 80, h: 40 }], doors: { top: { active: 1, x: 640 } } };
        M.makeScroll(room);
        return room;
    });
    expect([made.width, made.height, made.scroll]).toEqual([2560, 1440, true]);
    expect(made.enemies.map(g => g.count)).toEqual([6, 2]);
    expect([made.enemies[1].x, made.enemies[1].y]).toEqual([1280, 720]);
    expect(made.obstacles[0]).toEqual({ x: 80, y: 80, w: 160, h: 80 });
    expect(made.doors.top.x).toBeUndefined();

    await enterRoom(page, { ...made, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100, moveType: { type: 'static', x: 100, y: 100 } }] });
    const view = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const V = await import('/assets/js/modules/Viewport.js');
        const r = V.viewRect(Globals.canvas), c = Globals.canvas.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top), canvasW: Math.round(c.width), tf: Globals.canvas.style.transform };
    });
    await page.waitForTimeout(500);
    const a = await view();
    expect(a.canvasW).toBeGreaterThan(a.w * 1.9); // the canvas is the whole room...
    expect(a.w / a.h).toBeCloseTo(1280 / 720, 1); // ...but only a standard room's worth shows
    // Walk to the far corner: the view goes with you, and the window stays where it was on the screen
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Object.assign(Globals.player, { x: 2400, y: 1300 }); });
    await page.waitForTimeout(1200);
    const b = await view();
    expect(b.tf).not.toBe(a.tf);
    expect([b.w, b.h]).toEqual([a.w, a.h]);
    expect(Math.abs(b.left - a.left)).toBeLessThan(3);
    expect(Math.abs(b.top - a.top)).toBeLessThan(3);
    // Out of it: the whole room shows again
    await enterRoom(page, {});
    await page.waitForTimeout(300);
    expect(await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return [Globals.canvas.dataset.view || '', Globals.canvas.style.transform]; })).toEqual(['', '']);
    expect(errors).toEqual([]);
});

test('the timers keep the same width as they tick, so the HUD row stays still', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 2);
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['statsPanel', 'timer'])));
    await expect(page.locator('#timer')).toBeVisible();
    await page.waitForTimeout(1500); // (past the moment it pops in)
    const widths = new Set();
    for (let i = 0; i < 25; i++) {
        widths.add(Math.round(await page.locator('#timer').evaluate(el => el.getBoundingClientRect().width * 10)));
        await page.waitForTimeout(90);
    }
    expect([...widths]).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('an enemy frozen by your shot looks icy (not the white of "can\'t be hurt") and still takes damage', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 2);
    await page.waitForTimeout(500);
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    await enterRoom(page, { width: 800, height: 600, enemies: [{ type: 'grunt', count: 1, x: 600, y: 250, moveType: { type: 'static', x: 600, y: 250 } }] });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const en = Globals.enemies[0];
        Object.assign(en, { frozen: false, freezeEnd: 0, invulnerable: false, hp: 20 });
        Object.assign(Globals.gun.Bullet, { freezeChance: 1, freezeDuration: 5000, damage: 1 });
        Object.assign(Globals.gameData, { freezeCap: 1, freezeMaxMs: 5000 }); // (in play the chance is capped at 1 in 4 and a freeze at 1.5 s)
        Globals.keys.ArrowRight = true;
        for (let i = 0; i < 60 && en.hp > 17; i++) await new Promise(r => setTimeout(r, 100));
        Globals.keys.ArrowRight = false;
        await new Promise(r => setTimeout(r, 300)); // (past the hit flash)
        const c = Globals.ctx;
        c.fillStyle = '#000'; c.fillRect(0, 0, Globals.canvas.width, Globals.canvas.height);
        E.drawEnemies();
        const [rr, g, b] = c.getImageData(Math.round(en.x - en.size / 2), Math.round(en.y + en.size / 2), 1, 1).data;
        return { hp: en.hp, frozen: en.frozen, iced: en.iced, rgb: [rr, g, b] };
    });
    expect(r.hp).toBeLessThanOrEqual(17);
    expect([r.frozen, r.iced]).toEqual([true, true]);
    expect(r.rgb[2]).toBeGreaterThan(200); // blue...
    expect(r.rgb[0]).toBeLessThan(180);    // ...not white
    expect(errors).toEqual([]);
});

test('red shards always come from a boss and a portal (only green ones from enemies are a chance)', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    const r = await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Pickups.js');
        const boss = [], portal = [], green = [];
        for (let i = 0; i < 200; i++) {
            boss.push(P.calculateShardDrop('red', 'killBoss', { maxHp: 100 }));
            portal.push(P.calculateShardDrop('red', 'enterPortal', null));
            green.push(P.calculateShardDrop('green', 'killEnemy', { maxHp: 2 }));
        }
        return { boss: Math.min(...boss), portal: Math.min(...portal), greenZero: green.filter(n => n === 0).length };
    });
    expect(r.boss).toBeGreaterThan(0);
    expect(r.portal).toBeGreaterThan(0);
    expect(r.greenZero).toBeGreaterThan(50); // still only now and then
});

test('beating a twist room, a challenge or mini boss room, or earning a bonus is a chance at red shards', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 2);
    const r = await page.evaluate(async () => {
        const P = await import('/assets/js/modules/Pickups.js');
        const rate = key => { let got = 0; for (let i = 0; i < 400; i++) if (P.calculateShardDrop('red', key, null) > 0) got++; return got / 400; };
        return { twist: rate('beatTwist'), special: rate('beatSpecial'), bonus: rate('bonus') };
    });
    expect(r.twist).toBeGreaterThan(0.35); expect(r.twist).toBeLessThan(0.65);
    expect(r.special).toBeGreaterThan(0.6); expect(r.special).toBeLessThan(0.9);
    expect(r.bonus).toBeGreaterThan(0.2); expect(r.bonus).toBeLessThan(0.5);
    // A cleared twist room, with the roll fixed to come up: a red shard lands by you
    await enterRoom(page, { modifier: 'dark' });
    const shard = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.gameData.rewards.shards.red.beatTwist.chance = 1;
        Globals.groundItems = [];
        Globals.roomFreezeUntil = Date.now() - 2000;
        Globals.enemies.forEach(e => { e.hp = 0; });
        for (let i = 0; i < 40 && !Globals.groundItems.some(g => g.data?.shardType === 'red'); i++) await new Promise(r => setTimeout(r, 100));
        return Globals.groundItems.some(g => g.data?.shardType === 'red');
    });
    expect(shard).toBe(true);
});

test('beating a Funhouse room ends both the copy and the reversed controls', async ({ page }) => {
    await openGame(page); await playLevel(page, 5);
    await enterRoom(page, { modifier: 'funhouse' });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/RoomModifiers.js');
        const M = await import('/assets/js/modules/ModifierEffects.js');
        Globals.roomFreezeUntil = Date.now() - 2000;
        await new Promise(r => setTimeout(r, 300));
        const before = { rev: R.controlsReversed(), mir: M.isMirroring() };
        Globals.enemies.forEach(e => { e.hp = 0; });
        for (let i = 0; i < 30 && !Globals.roomData.cleared; i++) await new Promise(r => setTimeout(r, 100));
        await new Promise(r => setTimeout(r, 300));
        return { before, after: { rev: R.controlsReversed(), mir: M.isMirroring() } };
    });
    expect(r.before).toEqual({ rev: true, mir: true });
    expect(r.after).toEqual({ rev: false, mir: false });
});

test('in a Funhouse room the Keeper says what is going on, and says when it is over', async ({ page }) => {
    await openGame(page); await playLevel(page, 5);
    await page.evaluate(async () => {
        const N = await import('/assets/js/modules/Narrator.js'); N.hush();
        window.heard = '';
        new MutationObserver(() => { window.heard += document.getElementById('narrator')?.textContent + '\n'; })
            .observe(document.getElementById('narrator'), { childList: true, characterData: true, subtree: true });
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        const room = { modifier: 'funhouse', cleared: false, type: 'normal' };
        emit(EVENTS.ROOM_ENTERED, { room, firstVisit: true });
        room.cleared = true;
        emit(EVENTS.ROOM_CLEARED, { room });
    });
    await expect.poll(() => page.evaluate(() => window.heard), { timeout: 30000 }).toContain('left is right');
    await expect.poll(() => page.evaluate(() => window.heard), { timeout: 40000 }).toContain('the right way round again');
});
