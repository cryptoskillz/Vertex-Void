// Lock switch: every room that locks its doors has one (puzzle rooms too). It stands up while the doors are
// shut, and goes down when the room is beaten. Stepping on it starts the escape chain (Escape.js): 3 to 5
// switches, one at a time; after the last the room opens, the enemies run off, and nothing is earned.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('every room that locks its doors gets one lock switch, clear of the portal and obstacles', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const out = { combat: 0, bad: [], quiet: 0 };
        for (const [coord, entry] of Object.entries(Globals.levelMap)) {
            const room = entry.roomData;
            S.spawnSwitches(room);
            const locks = Globals.switches.filter(s => s.action === 'lock');
            const w = room.width || 800, h = room.height || 600;
            if (!S.roomLocksDoors(room)) { out.quiet++; if (locks.length) out.bad.push(coord + ' quiet room has one'); continue; }
            out.combat++;
            if (locks.length !== 1) { out.bad.push(coord + ' has ' + locks.length); continue; }
            const s = locks[0];
            if (Math.abs(s.x - w / 2) < 110 && Math.abs(s.y - h / 2) < 130) out.bad.push(coord + ' on the portal');
            if (s.x < 30 || s.y < 30 || s.x > w - 30 || s.y > h - 30) out.bad.push(coord + ' outside');
            if ((room.obstacles || []).some(o => s.x + 15 > o.x && s.x - 15 < o.x + o.w && s.y + 15 > o.y && s.y - 15 < o.y + o.h)) out.bad.push(coord + ' in an obstacle');
        }
        return out;
    });
    expect(r.bad).toEqual([]);
    expect(r.combat).toBeGreaterThan(2);
    expect(r.quiet).toBeGreaterThan(0); // start/shop/upgrade etc. have none
});

// Into a room of the level that locks its doors, with a stand-in enemy (frozen, off in a corner)
async function lockedRoom(page, pick = e => !e.roomData.isBoss && !e.roomData.rush && !e.roomData.puzzle && e.roomData.enemies?.length) {
    await page.evaluate(async (pickSrc) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        window.G = Globals;
        const pick = eval(pickSrc);
        const entry = Object.values(Globals.levelMap).find(e => S.roomLocksDoors(e.roomData) && pick(e));
        Globals.roomData = entry.roomData;
        Object.assign(Globals.roomData, { cleared: false, _escape: undefined, _escaped: undefined, _switchBrought: undefined });
        Globals.canvas.width = Globals.roomData.width || 800;
        Globals.canvas.height = Globals.roomData.height || 600;
        Globals.enemies = [];
        Globals.groundItems = [];
        Globals.roomFreezeUntil = Date.now() - 5000; // (well awake: no dead-on-arrival fix)
        S.spawnSwitches(Globals.roomData);
        Globals.enemies = [{ type: 'grunt', hp: 5, maxHp: 5, x: 60, y: 60, size: 20, isDead: false, frozen: true }];
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2 + 150, vx: 0, vy: 0, invulnUntil: Date.now() + 600000 });
        window.__wait = (ms = 120) => new Promise(r => setTimeout(r, ms));
        window.__lock = () => Globals.switches.find(s => s.action === 'lock');
        // Walk the chain: onto each switch as it shows up
        window.__runChain = async () => {
            const e = Globals.roomData._escape, seen = [];
            for (let n = 0; e && e.stage === 'chain' && n < 12; n++) {
                seen.push({ x: e.sw.x, y: e.sw.y, i: e.i });
                Object.assign(Globals.player, { x: e.sw.x, y: e.sw.y });
                const at = e.i; // (each pops up before it counts: wait for it to)
                for (let k = 0; k < 40 && e.i === at && e.stage === 'chain'; k++) await window.__wait(60);
            }
            return seen;
        };
    }, pick.toString());
    await page.waitForTimeout(250);
}

test('the lock switch stands up while the doors are shut and goes down when the room is beaten', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const { SFX } = await import('/assets/js/modules/Audio.js');
        const sounds = [];
        SFX.roomLock = () => sounds.push('lock');
        SFX.roomUnlock = () => sounds.push('unlock');
        const during = { locked: __lock().locked, down: __lock().down };
        G.enemies.forEach(e => { e.isDead = true; e.hp = 0; });
        await __wait(300);
        return { during, after: { locked: __lock().locked, down: __lock().down }, cleared: !!G.roomData.cleared, sounds };
    });
    expect(r).toEqual({ during: { locked: true, down: false }, after: { locked: false, down: true }, cleared: true, sounds: ['unlock'] });
});

test('escape: step on the lock switch, then each switch as it appears; the room opens, the enemies run, no bonuses', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const kinds = [], bonus = [];
        on(EVENTS.ESCAPE, ({ kind }) => kinds.push(kind));
        on(EVENTS.BONUS, ({ kind }) => bonus.push(kind));
        G.gameData.showSpeedyTimer = true;
        const streaks = [G.perfectStreak, G.noDamageStreak, G.shooterStreak];
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const e = G.roomData._escape;
        const started = { stage: e?.stage, total: e?.total, oneAtATime: !!e?.sw };
        const seen = await __runChain();
        await __wait(400);
        return {
            started, steps: seen.length, apart: seen.every((s, i) => i === 0 || Math.hypot(s.x - seen[i - 1].x, s.y - seen[i - 1].y) > 30),
            stage: G.roomData._escape.stage, enemies: G.enemies.length, cleared: !!G.roomData.cleared, locked: G.isRoomLocked(),
            drops: G.groundItems.length, bonus, kinds, streaksSame: [G.perfectStreak, G.noDamageStreak, G.shooterStreak].join() === streaks.join(),
        };
    });
    expect(r.started.stage).toBe('chain');
    expect(r.started.total).toBeGreaterThanOrEqual(3);
    expect(r.started.total).toBeLessThanOrEqual(5);
    expect(r.steps).toBe(r.started.total);
    expect(r).toMatchObject({ apart: true, stage: 'done', enemies: 0, cleared: true, locked: false, bonus: [], streaksSame: true }); // (the room's drops come: their own test)
    expect(r.kinds).toEqual(['start', 'done']);
});

test('a boss room: no lock switch while you can fight (a gun or bombs); a pacifist gets one, and the boss leaves with no prize', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page, e => e.roomData.isBoss && !e.roomData.finale);
    const r = await page.evaluate(async () => {
        const En = await import('/assets/js/modules/Enemies.js');
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const kinds = [];
        on(EVENTS.ESCAPE, ({ kind }) => kinds.push(kind));
        G.bossIntroEndTime = 0;
        G.enemies = En.spawnGroup({ type: 'boss5', count: 1, moveType: { x: 640, y: 200 } }, 0);
        G.enemies.forEach(b => { b.frozen = true; });
        G.portal.active = false;
        G.bossKilled = false;
        await __wait(200);
        // With a gun: there but pressed down, and standing on it does nothing
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const armed = { hidden: __lock().hidden, down: __lock().down, escape: !!G.roomData._escape };
        // Nothing that hurts: there it is. The pacifier and the pacifier bomb (with bombs to throw) don't count
        G.player.x = 640; G.player.y = 500;
        G.gun = await (await fetch('/json/rewards/items/guns/player/pacifier.json')).json();
        G.bomb = await (await fetch('/json/rewards/items/bombs/pacifier.json')).json();
        G.player.inventory.bombs = 3;
        await __wait(200);
        const pacifist = { hidden: __lock().hidden, down: __lock().down };
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        await __wait(400);
        return { armed, pacifist, bosses: G.enemies.filter(e => e.type === 'boss').length, portal: !!G.portal.active, bossKilled: !!G.bossKilled, kinds };
    });
    expect(r).toEqual({ armed: { hidden: true, down: true, escape: false }, pacifist: { hidden: false, down: false }, bosses: 0, portal: true, bossKilled: false, kinds: ['start', 'boss'] });
});

test("the ghost's lock pushes the switch down: it can't be pressed, and a chain already going waits", async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const ghost = { type: 'ghost', locksRoom: true, isDead: false, hp: 1e6, x: -999, y: -999, frozen: true, size: 40 };
        G.enemies.push(ghost);
        await __wait(200);
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const locked = { down: __lock().down, escape: !!G.roomData._escape };
        // She lets go: it comes back up, and works
        ghost.locksRoom = false;
        G.player.x = G.canvas.width / 2; G.player.y = G.canvas.height / 2 + 150;
        await __wait(200);
        const up = !__lock().down;
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const e = G.roomData._escape, before = e.i;
        // She locks you in again mid-chain: stepping on the next one does nothing
        ghost.locksRoom = true;
        Object.assign(G.player, { x: e.sw.x, y: e.sw.y });
        await __wait(250);
        return { locked, up, chain: e.stage, paused: e.i === before };
    });
    expect(r).toEqual({ locked: { down: true, escape: false }, up: true, chain: 'chain', paused: true });
});

test('lockSwitch false leaves it out, and x/y places it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const room = { width: 800, height: 600, enemies: [{ type: 'grunt' }] };
        S.spawnSwitches({ ...room, lockSwitch: false });
        const none = Globals.switches.length;
        S.spawnSwitches({ ...room, lockSwitch: { x: 123, y: 456 } });
        const s = Globals.switches[0];
        return { none, at: [s.x, s.y], action: s.action };
    });
    expect(r).toEqual({ none: 0, at: [123, 456], action: 'lock' });
});

// The pacifist streak (a HUD unlock, like the shooter one): locked rooms left without a kill. An escape counts,
// a kill resets it, and the streak pays like the others when it reaches its goal.
test('pacifist streak: escaping a locked room counts, a kill resets it, the goal pays out and the Keeper says so', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const UI = await import('/assets/js/modules/UI.js');
        const bonus = []; on(EVENTS.BONUS, ({ kind }) => bonus.push(kind));
        G.pacifistStreak = 0;
        G.killsInRoom = 0;
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        await __wait(300);
        const afterEscape = G.pacifistStreak;
        UI.updateGameStats('kill', { type: 'grunt' }); // a kill anywhere ends it... (counted against the room)
        const killed = G.killsInRoom;
        // ...and a room left after a kill resets it
        G.roomData.cleared = false; G.roomData._escape = undefined; G.roomData._escaped = undefined;
        G.enemies = [{ type: 'grunt', hp: 0, x: 60, y: 60, size: 20, isDead: true }];
        await __wait(300);
        const afterKill = G.pacifistStreak;
        // One short of the goal, then an escape: it pays
        G.gameData.rewards = G.gameData.rewards || true;
        G.pacifistStreak = (G.gameData.pacifistGoal || 3) - 1;
        G.killsInRoom = 0; G.groundItems = [];
        G.roomData.cleared = false; G.roomData._escape = undefined; G.roomData._escaped = undefined;
        G.enemies = [{ type: 'grunt', hp: 5, maxHp: 5, x: 60, y: 60, size: 20, isDead: false, frozen: true }];
        await __wait(200);
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const real = Math.random;
        Math.random = () => 0.01; // (the drop itself is a roll: make it land)
        await __runChain();
        await __wait(300);
        Math.random = real;
        const chip = document.getElementById('pacifist-count');
        return { afterEscape, killed, afterKill, paid: bonus.includes('pacifist'), reset: G.pacifistStreak, drops: G.groundItems.length > 0, chip: !!chip };
    });
    expect(r).toEqual({ afterEscape: 1, killed: 1, afterKill: 0, paid: true, reset: 0, drops: true, chip: true });
    const line = await page.evaluate(async () => (await (await fetch('/json/narration/events.json')).json())['bonus:pacifist']?.length);
    expect(line).toBeGreaterThan(0);
});

// Pip and Bran (levels 2 and 3) come before you'd have to fight: a pacifist gets the switch there too. Bomb ammo
// with no bomb to throw doesn't count as armed. The chain lets the boss run off and opens the portal, and Pip's
// room still puts down the peashooter and a bomb, to take or leave.
async function bossRoom(page, level) {
    await openGame(page);
    await playLevel(page, level);
    await page.waitForTimeout(800);
    await page.evaluate(async () => {
        const { Globals: G } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        window.G = G;
        G.player.invuln = true;
        G.goldenPath.slice(1).forEach(to => { const [x, y] = to.split(',').map(Number); R.changeRoom(x - G.player.roomX, y - G.player.roomY); });
    });
    await page.waitForFunction(() => G.enemies.some(e => e.type === 'boss') && Date.now() > (G.bossIntroEndTime || 0) + 300, null, { timeout: 10000 });
}
const escapeNow = () => async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const lock = G.switches.find(s => s.action === 'lock');
    const shown = { down: lock.down, hidden: lock.hidden };
    Object.assign(G.player, { x: lock.x, y: lock.y });
    await wait(300);
    const e = G.roomData._escape;
    for (let n = 0; e && e.stage === 'chain' && n < 12; n++) {
        Object.assign(G.player, { x: e.sw.x, y: e.sw.y });
        const at = e.i;
        for (let k = 0; k < 40 && e.i === at && e.stage === 'chain'; k++) await wait(60);
    }
    await wait(1500);
    return { shown, stage: e?.stage, portal: !!G.portal.active, beaten: !!G.bossKilled, boss: G.enemies.filter(x => x.type === 'boss' && !x.isDead).length };
};

test('Pip (level 2): no gun yet, bomb ammo but no bomb: the switch is there, its chain sends him off and opens the portal, and the tools still drop', async ({ page }) => {
    await bossRoom(page, 2);
    const r = await page.evaluate(async src => {
        const run = eval(src);
        const armedBefore = { gun: !!G.gun?.Bullet && !G.gun.Bullet.NoBullets, ammo: G.player.inventory.bombs };
        const out = await run();
        out.armedBefore = armedBefore;
        out.items = G.groundItems.map(i => (i.data?.location || '').split('/').pop()).sort();
        return out;
    }, `(${escapeNow.toString()})()`);
    expect(r.armedBefore.gun).toBe(false);
    expect(r).toMatchObject({ shown: { down: false, hidden: false }, stage: 'done', portal: true, beaten: false, boss: 0, items: ['normal.json', 'peashooter.json'] });
});

test('Bran (level 3) with no gun and no bomb: the switch is there and its chain opens the portal; with the gun it hides', async ({ page }) => {
    await bossRoom(page, 3);
    const hiddenArmed = await page.evaluate(async () => { await new Promise(r => setTimeout(r, 100)); return G.switches.find(s => s.action === 'lock').hidden; });
    expect(hiddenArmed).toBe(true); // (a run that starts at level 3 is handed the peashooter)
    const r = await page.evaluate(async src => {
        G.gun = { Bullet: { NoBullets: true } }; G.bomb = {}; // put them both down
        await new Promise(r => setTimeout(r, 150));
        return eval(src)();
    }, `(${escapeNow.toString()})()`);
    expect(r).toMatchObject({ shown: { down: false, hidden: false }, stage: 'done', portal: true, beaten: false, boss: 0 });
});

test('beating Pip drops the peashooter and a bomb; leave them and the Keeper notices on the way out', async ({ page }) => {
    await bossRoom(page, 2);
    const r = await page.evaluate(async () => {
        const N = await import('/assets/js/modules/Narrator.js');
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        G.enemies.filter(e => e.type === 'boss').forEach(e => { e.hp = 0; });
        for (let i = 0; i < 60 && G.groundItems.length < 2; i++) await new Promise(r => setTimeout(r, 100));
        const items = G.groundItems.map(i => (i.data?.location || '').split('/').pop()).sort();
        const lines = await (await fetch('/json/narration/events.json')).json();
        N.hush();
        emit(EVENTS.LEVEL_COMPLETE, { level: 'Tooling Up' });
        const s = N.nowSaying();
        const first = s.current?.keeper;
        // Take the gun, leave the bomb
        G.groundItems = G.groundItems.filter(i => !/peashooter/.test(i.data.location));
        N.hush();
        emit(EVENTS.LEVEL_COMPLETE, { level: 'Tooling Up' });
        const second = N.nowSaying().current?.keeper;
        N.hush();
        return { items, both: lines['leftTools:both'].map(l => l.keeper).includes(first), bomb: lines['leftTools:bomb'].map(l => l.keeper).includes(second), gunLines: lines['leftTools:gun'].length };
    });
    expect(r).toEqual({ items: ['', 'normal.json', 'peashooter.json'], both: true, bomb: true, gunLines: 2 });
});

test('leave Pip\'s gun and bomb on the floor and take the portal: level 3 starts with no gun and no bomb', async ({ page }) => {
    await bossRoom(page, 2);
    await page.evaluate(async () => {
        G.enemies.filter(e => e.type === 'boss').forEach(e => { e.hp = 0; });
        for (let i = 0; i < 60 && !(G.portal.active && G.groundItems.length >= 2); i++) await new Promise(r => setTimeout(r, 100));
        const { handleLevelComplete } = await import('/assets/js/modules/Entities.js');
        handleLevelComplete();
    });
    // Through any unlock screen to level 3
    await expect.poll(async () => page.evaluate(async () => {
        document.getElementById('unlock-ok-btn')?.click();
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Globals.gameState === 1 && !Globals.isInitializing && /Bran|3/.test(Globals.gameData?.name + (Globals.gameData?.bossRoom || '')) && !!Globals.player;
    }), { timeout: 20000 }).toBe(true);
    await page.waitForTimeout(1200);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { gunId, bombId } = await import('/assets/js/modules/Persistence.js');
        return { level: Globals.gameData.bossRoom, gun: gunId(), bomb: bombId() };
    });
    expect(r.level).toContain('boss3');
    expect(r.gun).toBeNull();
    expect(r.bomb).toBeNull();
});

test('escape: a turret powers down where it stands, one stuck on a pit island fizzles out too, one that can walk runs; none of it is a kill', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const kills = [];
        on(EVENTS.ENEMY_KILLED, () => kills.push('kill'));
        const stats = JSON.stringify([G.killEnemyCount, G.killsInRoom]), streak = G.pacifistStreak || 0;
        // A pit ring round (200,200) with an enemy in the middle; a turret; a walker in the open
        const W = G.canvas.width, H = G.canvas.height;
        G.roomData.obstacles = [
            { type: 'pit', x: 140, y: 140, w: 120, h: 30 }, { type: 'pit', x: 140, y: 230, w: 120, h: 30 },
            { type: 'pit', x: 140, y: 140, w: 30, h: 120 }, { type: 'pit', x: 230, y: 140, w: 30, h: 120 },
        ];
        const { getObstacles } = await import('/assets/js/modules/Obstacles.js');
        G.enemies = [
            { type: 'grunt', hp: 5, x: 200, y: 200, size: 12, isDead: false, frozen: true, speed: 1 },
            { type: 'tank', hp: 5, x: W - 100, y: 100, size: 20, isDead: false, frozen: true, speed: 0, moveType: { type: 'static' } },
            { type: 'grunt', hp: 5, x: W / 2 + 120, y: H / 2, size: 15, isDead: false, frozen: true, speed: 1 },
        ];
        const pitsSeen = getObstacles().filter(o => o.type === 'pit').length;
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        const e = G.roomData._escape;
        const runners = e.runners.map(x => ({ fizzle: !!x.fizzle, turret: !!x.turret, x: Math.round(x.x) }));
        // A late spawn after the escape leaves too
        G.enemies.push({ type: 'grunt', hp: 5, x: W / 2 - 120, y: H / 2, size: 15, isDead: false, frozen: true, speed: 1 });
        await __wait(1600);
        return { pitsSeen, runners, left: G.enemies.length, gone: e.runners.length, kills, drops: G.groundItems.length, same: JSON.stringify([G.killEnemyCount, G.killsInRoom]) === stats, streakHeld: (G.pacifistStreak || 0) >= streak && (G.pacifistStreak || 0) > 0 };
    });
    expect(r.pitsSeen).toBe(4);
    expect(r.runners).toEqual([
        { fizzle: true, turret: false, x: expect.any(Number) },
        { fizzle: true, turret: true, x: expect.any(Number) },
        { fizzle: false, turret: false, x: expect.any(Number) },
    ]);
    expect(r).toMatchObject({ left: 0, gone: 0, kills: [], same: true, streakHeld: true }); // (the room's own drops do come: an escape gets those) // (an escape adds to the pacifist streak)
});

test('escape gives the room\'s drops once it opens; picking up a gun modifier with no gun gets mocked now and then; the escape lines are not every room', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const R = await import('/assets/js/modules/Rewards.js');
        const N = await import('/assets/js/modules/Narrator.js');
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        const lines = await (await fetch('/json/narration/events.json')).json();
        // A room whose table always drops something
        G.roomData.item = { common: { count: 1, dropChance: 1 }, uncommon: { count: 0, dropChance: 0 }, rare: { count: 0, dropChance: 0 }, legendary: { count: 0, dropChance: 0 } };
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        for (let i = 0; i < 30 && !G.groundItems.length; i++) await __wait(100);
        const drops = G.groundItems.length;
        // No gun, pick up a gun modifier: always mocked when the dice say so, once a level
        G.gun = { Bullet: { NoBullets: true } };
        const real = Math.random; Math.random = () => 0.01;
        N.hush();
        emit(EVENTS.ITEM_PICKED_UP, { item: { type: 'modifier', modify: 'gun', name: '2 way fire' } });
        const mocked = lines.armingPacifist.map(l => l.keeper).includes(N.nowSaying().current?.keeper);
        N.hush();
        emit(EVENTS.ITEM_PICKED_UP, { item: { type: 'modifier', modify: 'gun', name: '2 way fire' } });
        const twice = !!N.nowSaying().current;
        // Escape lines: the first is said; with the dice against, the next rooms are quiet
        emit(EVENTS.RUN_STARTED, {});
        N.hush(); emit(EVENTS.ESCAPE, { kind: 'start' }); const first = !!N.nowSaying().current;
        Math.random = () => 0.99;
        let later = 0;
        for (let i = 0; i < 6; i++) { G.player.roomX = 10 + i; N.hush(); emit(EVENTS.ESCAPE, { kind: 'start' }); emit(EVENTS.ESCAPE, { kind: 'done' }); if (N.nowSaying().current) later++; }
        N.hush(); emit(EVENTS.ESCAPE, { kind: 'boss' }); const boss = !!N.nowSaying().current;
        Math.random = real; N.hush();
        return { drops, mocked, twice, first, later, boss };
    });
    expect(r).toEqual({ drops: 1, mocked: true, twice: false, first: true, later: 0, boss: true });
});

test('a pacifist streak survives an enemy that runs into you and dies of it, but not one you shoot', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { updateGameStats } = await import('/assets/js/modules/UI.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.killsInRoom = 0;
        updateGameStats('kill', { type: 'grunt', lastHitBy: 'contact' });
        updateGameStats('kill', { type: 'grunt', lastHitBy: 'enemy' });
        const afterContact = Globals.killsInRoom;
        updateGameStats('kill', { type: 'grunt', lastHitBy: 'weapon' });
        return { afterContact, afterShot: Globals.killsInRoom };
    });
    expect(r).toEqual({ afterContact: 0, afterShot: 1 });
});

test('a new run at level 4 with no gun or bomb: the Keeper puts a peashooter and a bomb down ("still scared..."); not on Replay Level', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { Save, KEYS } = await import('/assets/js/modules/Storage.js');
        const P = await import('/assets/js/modules/Perks.js');
        const N = await import('/assets/js/modules/Narrator.js');
        const lines = await (await fetch('/json/narration/events.json')).json();
        const strip = () => { Globals.gun = {}; Globals.bomb = {}; Globals.groundItems = []; Globals.roomData.isBoss = false; N.hush(); };
        Save.set(KEYS.CURRENT_LEVEL, 'json/levels/4.json');
        // Replay Level: no fresh run, nothing
        strip(); Globals.freshRun = false;
        const replay = (await P.offerTools()).length;
        // New run at level 4
        strip(); Globals.freshRun = true;
        const items = await P.offerTools();
        const said = N.nowSaying().current?.keeper;
        const kinds = items.map(i => i.offered).sort();
        const clear = items.every(i => Math.hypot(i.x - Globals.canvas.width / 2, i.y - Globals.canvas.height / 2) > 100);
        // Only once
        const again = (await P.offerTools()).length;
        // A new run at level 5: nothing
        strip(); Globals.freshRun = true; Save.set(KEYS.CURRENT_LEVEL, 'json/levels/5.json');
        const level5 = (await P.offerTools()).length;
        // Armed at level 4: nothing
        strip(); Save.set(KEYS.CURRENT_LEVEL, 'json/levels/4.json'); Globals.freshRun = true;
        Globals.gun = { Bullet: { damage: 1 } }; Globals.bomb = { name: 'normal' };
        const armed = (await P.offerTools()).length;
        N.hush();
        return { replay, kinds, said, clear, again, level5, armed, line: lines.toolsOffered[0].keeper };
    });
    expect(r).toEqual({ replay: 0, kinds: ['bomb', 'gun'], said: 'still scared to use the things you love?', clear: true, again: 0, level5: 0, armed: 0, line: 'still scared to use the things you love?' });
});

test('a new run from the main menu at level 4 really offers them in the start room', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await page.evaluate(async () => {
        const { Save, KEYS } = await import('/assets/js/modules/Storage.js');
        const u = Save.json(KEYS.UNLOCKS, {});
        u['game.json'] = { ...(u['game.json'] || {}), startLevel: 'json/levels/4.json' };
        Save.set(KEYS.UNLOCKS, u);
        const { Globals } = await import('/assets/js/modules/Globals.js');
        await Globals.newRun();
    });
    await expect.poll(() => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Globals.groundItems.filter(i => i.offered).map(i => i.offered).sort().join();
    }), { timeout: 15000 }).toBe('bomb,gun');
});

test('kill the enemies while the escape chain is running: the chain goes, the lock switch stays down, and it is an ordinary clear', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    const r = await page.evaluate(async () => {
        const R = await import('/assets/js/modules/Escape.js');
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(300);
        const e = G.roomData._escape;
        // One switch of the chain pressed, then the enemy dies
        Object.assign(G.player, { x: e.sw.x, y: e.sw.y });
        for (let k = 0; k < 40 && e.i === 0; k++) await __wait(60);
        const pressed = e.i;
        Object.assign(G.player, { x: G.canvas.width / 2, y: G.canvas.height / 2 + 150 });
        G.enemies.forEach(en => { en.hp = 0; en.isDead = true; });
        await __wait(500);
        return { pressed, stage: e.stage, amber: !!e.sw, down: __lock().down, escaped: !!G.roomData._escaped, cleared: !!G.roomData.cleared, locked: G.isRoomLocked(), canEscape: R.canEscape(G.roomData) };
    });
    expect(r).toEqual({ pressed: 1, stage: 'cancelled', amber: false, down: true, escaped: false, cleared: true, locked: false, canEscape: false });
});

// Deferred, not forgotten (Chris, 21 Dec): the ones you let run turn up in the boss room
async function escapeThenBoss(page, gun) {
    await openGame(page);
    await playLevel(page, 4);
    await lockedRoom(page);
    return page.evaluate(async (gun) => {
        const En = await import('/assets/js/modules/Enemies.js');
        const N = await import('/assets/js/modules/Narrator.js');
        G.runaways = [];
        G.enemies = [En.spawnGroup({ type: 'grunt', count: 1, x: 200, y: 200, variant: 'speedy', shape: 'square' }, 0)[0]];
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        for (let k = 0; k < 50 && G.roomData._escape?.stage !== 'done'; k++) await __wait(60); // (slow under load)
        await __wait(300);
        const ran = G.runaways.map(r => [r.variant, r.shape]);
        // Into the boss room
        G.gun = await (await fetch(`/json/rewards/items/guns/player/${gun}.json`)).json();
        G.player.inventory.bombs = 0;
        const boss = Object.values(G.levelMap).find(e => e.roomData.isBoss).roomData;
        G.roomData = boss;
        boss.cleared = false;
        N.hush();
        En.spawnEnemies();
        await __wait(300);
        const said = [N.nowSaying().current, ...N.nowSaying().queue].map(l => l?.keeper || '').join(' ');
        return { ran, said, back: G.enemies.filter(e => e.cameBack).map(e => [e.variant, e.shape, e.mode]), watchers: (boss._watchers || []).length, left: G.runaways.length };
    }, gun);
}

test('deferred, not forgotten: armed, the enemies you let run are back in the boss room, angry', async ({ page }) => {
    const r = await escapeThenBoss(page, 'peashooter');
    expect(r.ran).toEqual([['speedy', 'square']]);
    expect(r.back).toEqual([['speedy', 'square', 'angry']]);
    expect(r.watchers).toBe(0);
    expect(r.left).toBe(0);
    expect(r.said).toContain('deferred');
});

test('deferred, not forgotten: a pacifist gets them as an audience outside the room, chanting for the boss, gone when it is', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1000 }); // (room round the game for them to stand in)
    const r = await escapeThenBoss(page, 'pacifier');
    expect(r.back).toEqual([]);
    expect(r.watchers).toBe(1);
    expect(r.said).toContain('they respect the run, foolish.');
    const after = await page.evaluate(async () => {
        const Esc = await import('/assets/js/modules/Escape.js');
        const room = G.roomData;
        room._chantAt = 0;
        await __wait(200);
        const chant = Esc.crowdChant(room);
        const crowd = document.getElementById('crowd');
        const outside = !!crowd && crowd.style.display !== 'none';
        G.enemies.filter(e => e.type === 'boss').forEach(b => { b.isDead = true; });
        await __wait(1800);
        return { chant: !!chant, outside, gone: (room._watchers || []).length === 0, hidden: crowd?.style.display === 'none' };
    });
    expect(after).toEqual({ chant: true, outside: true, gone: true, hidden: true });
});
