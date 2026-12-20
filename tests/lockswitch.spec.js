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

test('escape: step on the lock switch, then each switch as it appears; the room opens, the enemies run, nothing is earned', async ({ page }) => {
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
    expect(r).toMatchObject({ apart: true, stage: 'done', enemies: 0, cleared: true, locked: false, drops: 0, bonus: [], streaksSame: true });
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
        // With a gun: hidden, and standing on it does nothing
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        const armed = { hidden: __lock().hidden, escape: !!G.roomData._escape };
        // No gun and no bombs: there it is
        G.player.x = 640; G.player.y = 500;
        G.gun = { Bullet: { NoBullets: true } };
        G.player.inventory.bombs = 0;
        await __wait(200);
        const pacifist = { hidden: __lock().hidden };
        Object.assign(G.player, { x: __lock().x, y: __lock().y });
        await __wait(200);
        await __runChain();
        await __wait(400);
        return { armed, pacifist, bosses: G.enemies.filter(e => e.type === 'boss').length, portal: !!G.portal.active, bossKilled: !!G.bossKilled, kinds };
    });
    expect(r).toEqual({ armed: { hidden: true, escape: false }, pacifist: { hidden: false }, bosses: 0, portal: true, bossKilled: false, kinds: ['start', 'boss'] });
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
