// Lock switch: every room that locks its doors has one. It goes down (with a sound) as the doors lock
// and back up (with another) when the room is beaten.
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
            if (room.puzzle) continue; // (puzzle rooms have none: see puzzles.spec.js)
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

test('the lock switch follows the doors: down with a clunk on entry, up with a chime when cleared', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const { SFX } = await import('/assets/js/modules/Audio.js');
        const sounds = [];
        SFX.roomLock = () => sounds.push('lock');
        SFX.roomUnlock = () => sounds.push('unlock');
        const frame = () => new Promise(res => setTimeout(res, 120));
        const entry = Object.values(Globals.levelMap).find(e => S.roomLocksDoors(e.roomData) && !e.roomData.isBoss && !e.roomData.rush);
        Globals.roomData = entry.roomData;
        Globals.roomData.cleared = false;
        Globals.enemies = [];
        S.spawnSwitches(Globals.roomData);
        const lock = () => Globals.switches.find(s => s.action === 'lock');
        const before = lock().locked;
        Globals.enemies = [{ type: 'grunt', hp: 5, x: -999, y: -999, isDead: false, frozen: true }];
        await frame();
        const during = lock().locked;
        // Standing on it does nothing
        Object.assign(Globals.player, { x: lock().x, y: lock().y });
        await frame();
        const stillLocked = lock().locked;
        Globals.enemies = [];
        await frame();
        return { before, during, stillLocked, after: lock().locked, sounds };
    });
    expect(r).toEqual({ before: false, during: true, stillLocked: true, after: false, sounds: ['lock', 'unlock'] });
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
