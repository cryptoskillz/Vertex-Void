const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

// A fake pad: tests set window.__pad.buttons[i] / axes[i] and the game reads it through getGamepads
async function fakePad(page) {
    await page.addInitScript(() => {
        window.__pad = { index: 0, connected: true, mapping: 'standard', id: 'fake pad', axes: [0, 0, 0, 0], buttons: [] };
        for (let i = 0; i < 17; i++) window.__pad.buttons.push({ pressed: false, value: 0 });
        navigator.getGamepads = () => [window.__pad];
        window.__downs = [];
        window.addEventListener('keydown', e => window.__downs.push(e.code));
    });
}
const press = (page, i, on = true) => page.evaluate(([i, on]) => { window.__pad.buttons[i] = { pressed: on, value: on ? 1 : 0 }; }, [i, on]);
const stick = (page, axes) => page.evaluate(a => { window.__pad.axes = a; }, axes);
const keys = page => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    return Object.keys(Globals.keys).filter(k => Globals.keys[k]).sort();
});
// The level can still be switching screens just after it loads, and a button held through a screen change is
// ignored until let go (on purpose), so wait until play has run for a moment before pressing anything
async function ready(page) {
    await page.waitForFunction(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        if (Globals.gameState !== 1 || Globals.isInitializing) { window.__playSince = null; return false; }
        window.__playSince = window.__playSince || performance.now();
        // (the page can reload once while the level loads: performance.now starts again then)
        return performance.now() > 1500 && performance.now() - window.__playSince > 400;
    }, null, { polling: 50 });
}
// Press a button again (let go, then press) until it has worked: right after a level loads the page can
// still reload or change screens, and a button held through a screen change is ignored until let go
async function pressUntil(page, i, check) {
    await expect.poll(async () => {
        if (await check()) return true;
        await press(page, i, false);
        await page.waitForTimeout(50);
        await press(page, i);
        await page.waitForTimeout(100);
        return check();
    }, { timeout: 10000 }).toBe(true);
}
const state = page => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameState);

test('pad: left stick moves, right stick aims, A uses, B bombs', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await ready(page);
    await stick(page, [0.9, -0.8, 0, 0]);
    await expect.poll(() => keys(page)).toEqual(['KeyD', 'KeyW']);
    await stick(page, [0, 0, -0.2, 0.9]); // aim mostly down: only one arrow
    await expect.poll(() => keys(page)).toEqual(['ArrowDown']);
    await stick(page, [0, 0, 0.7, -0.7]); // up and right: both arrows, a diagonal shot
    await expect.poll(() => keys(page)).toEqual(['ArrowRight', 'ArrowUp']);
    await stick(page, [0, 0, 0.1, 0.1]); // a resting thumb does nothing
    await expect.poll(() => keys(page)).toEqual([]);
    await pressUntil(page, 1, async () => (await keys(page)).join() === 'KeyB');
    await press(page, 1, false);
    await expect.poll(() => keys(page)).toEqual([]);
});

test('pad: START pauses, the menu highlights Continue, and A presses it', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await playLevel(page, 1); // level 0 has no pause
    await ready(page);
    await pressUntil(page, 9, async () => await state(page) === 3); // GAMEMENU
    await press(page, 9, false);
    await expect(page.locator('#continueBtn')).toHaveClass(/pad-focus/);
    // the run's stats, not the page's placeholder
    await expect(page.locator('#stats')).toContainText('Total kills');
    // the buttons don't name keyboard keys while you're on the pad
    await expect(page.locator('#restartBtn')).toHaveText('Replay Level');
    await expect(page.locator('#continueBtn')).toHaveText('Continue');
    // a screenshot shortcut on the keyboard doesn't bring the keys back
    await page.keyboard.down('Meta'); await page.keyboard.down('Shift'); await page.keyboard.press('Digit4'); await page.keyboard.up('Shift'); await page.keyboard.up('Meta');
    await page.waitForTimeout(100);
    await expect(page.locator('#restartBtn')).toHaveText('Replay Level');
    // move off Continue and back again
    await press(page, 15); await expect(page.locator('#restartBtn')).toHaveClass(/pad-focus/); await press(page, 15, false);
    await press(page, 14); await expect(page.locator('#continueBtn')).toHaveClass(/pad-focus/); await press(page, 14, false);
    await press(page, 0);
    await expect.poll(() => state(page)).toBe(1); // back in play
    // the A that pressed Continue isn't also Space in the room
    expect(await keys(page)).toEqual([]);
    await press(page, 0, false);
    await expect(page.locator('.pad-focus')).toHaveCount(0);
});

test('pad: B backs out of the pause menu', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).gameMenu());
    await expect.poll(() => state(page)).toBe(3);
    await pressUntil(page, 1, async () => await state(page) === 1);
});

test('pad: a Switch Pro pad uses the button marked A, and prompts say A instead of SPACE', async ({ page }) => {
    await fakePad(page);
    await page.addInitScript(() => { window.__pad.id = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'; });
    await openGame(page);
    await ready(page);
    // Nintendo's A is on the right: standard button 1. It holds Space (use); the bottom one (B) bombs
    // (Space is used up as soon as the game sees it, so look at the key presses the pad made)
    await pressUntil(page, 1, () => page.evaluate(() => window.__downs.includes('Space')));
    await press(page, 1, false);
    await page.evaluate(() => { window.__downs = []; });
    await pressUntil(page, 0, () => page.evaluate(() => window.__downs.includes('KeyB')));
    expect(await page.evaluate(() => window.__downs.includes('Space'))).toBe(false);
    await press(page, 0, false);
    const said = await page.evaluate(async () => {
        const U = await import('/assets/js/modules/Utils.js');
        const pad = U.keyText('Press SPACE to open door');
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' })); // made up: doesn't count as typing
        return pad;
    });
    expect(said).toBe('Press A to open door');
    await page.keyboard.press('q'); // a real key press: prompts go back to keys
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Utils.js')).keyText('Press SPACE'))).toBe('Press SPACE');
});

test('pad: a PlayStation pad is named by its shapes', async ({ page }) => {
    await fakePad(page);
    await page.addInitScript(() => { window.__pad.id = 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'; });
    await openGame(page);
    await ready(page);
    await stick(page, [0.9, 0, 0, 0]);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Utils.js')).keyText('SPACE'))).toBe('✕');
});

test('two arrows together shoot diagonally', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { shotVector } = await import('/assets/js/modules/RoomModifiers.js');
        const set = codes => { Globals.keys = {}; codes.forEach(c => { Globals.keys[c] = true; }); };
        set(['ArrowUp', 'ArrowRight']); const diag = shotVector();
        set(['ArrowUp', 'ArrowDown']); const cancel = shotVector();
        set(['ArrowLeft']); const left = shotVector();
        Globals.keys = {};
        return { diag: diag.map(v => +v.toFixed(3)), cancel, left }; // fireBullet goes by the vector's angle, at the gun's speed
    });
    expect(r.diag).toEqual([0.707, -0.707]);
    expect(r.cancel).toEqual([0, -1]);
    expect(r.left).toEqual([-1, 0]);
});

test('pad rumbles at a screen shake (a bomb), a recoil shot, getting hit and the ghost', async ({ page }) => {
    await fakePad(page);
    await page.addInitScript(() => {
        window.__rumbles = [];
        window.__pad.vibrationActuator = { playEffect: (type, p) => { window.__rumbles.push(p); return Promise.resolve('complete'); } };
    });
    await openGame(page);
    await ready(page);
    await stick(page, [0.9, 0, 0, 0]); // use the pad, so it rumbles
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.usingPad)).toBe(true);
    await stick(page, [0, 0, 0, 0]);
    const strongest = () => page.evaluate(() => { const r = window.__rumbles; window.__rumbles = []; return r.length ? Math.max(...r.map(e => e.strongMagnitude)) : null; });
    const wait = () => page.waitForTimeout(1000); // let the last one finish, so a weaker one isn't held back

    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.screenShake.power = 20; Globals.screenShake.endAt = Date.now() + 500; });
    await expect.poll(strongest).toBe(1); // a big bomb: full rumble
    await wait();

    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), recoil: 3 }; Globals.player.lastShot = Date.now(); });
    await expect.poll(strongest).toBeCloseTo(0.45, 2); // the shotgun's kick
    await wait();

    await page.evaluate(async () => { const { emit, EVENTS } = await import('/assets/js/modules/Events.js'); emit(EVENTS.GHOST_APPEARED, { x: 0, y: 0 }); });
    await expect.poll(strongest).toBe(0.6);
    await wait();

    await page.evaluate(async () => { const { emit, EVENTS } = await import('/assets/js/modules/Events.js'); emit(EVENTS.PLAYER_HURT, { amount: 1, hp: 2 }); });
    await expect.poll(strongest).toBe(0.7);
});

test('Secret Sense: a sonar ping, and the pad knocks twice, in a room hiding a secret wall, only with the upgrade', async ({ page }) => {
    await fakePad(page);
    await page.addInitScript(() => {
        window.__rumbles = [];
        window.__pad.vibrationActuator = { playEffect: (type, p) => { window.__rumbles.push(p); return Promise.resolve('complete'); } };
    });
    await openGame(page);
    await playLevel(page, 1);
    await ready(page);
    await stick(page, [0.9, 0, 0, 0]);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.usingPad)).toBe(true);
    await stick(page, [0, 0, 0, 0]);
    await page.waitForTimeout(1000);
    // Walk "into" a room that hides a wall, and into one that doesn't
    const enter = (secret, perk) => page.evaluate(async ([secret, perk]) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        const P = await import('/assets/js/modules/Persistence.js');
        P.saveUpgrades(perk ? [{ type: 'perk', attr: 'secretSense', value: 1 }] : []);
        Object.values(Globals.roomData.doors).forEach(d => { d.hidden = false; });
        if (secret) Object.assign(Globals.roomData.doors.left, { active: 1, hidden: true });
        const { SFX } = await import('/assets/js/modules/Audio.js');
        let pings = 0; const sonar = SFX.sonar; SFX.sonar = () => { pings++; sonar(); };
        window.__rumbles = [];
        emit(EVENTS.ROOM_ENTERED, { x: 0, y: 0, room: Globals.roomData, firstVisit: true });
        await new Promise(r => setTimeout(r, 1000));
        SFX.sonar = sonar;
        return [pings, window.__rumbles.length];
    }, [secret, perk]);
    expect(await enter(true, true)).toEqual([1, 2]);   // ping, knock knock
    expect(await enter(false, true)).toEqual([0, 0]);  // nothing hidden here
    expect(await enter(true, false)).toEqual([0, 0]);  // without the upgrade
    // and it's on sale in the upgrade room
    const room = await page.evaluate(async () => (await (await fetch('/json/rooms/special/upgrade/room.json')).json()).switches);
    expect(Object.values(room).some(s => s.name === 'Secret Sense' && s.modify.attr === 'secretSense')).toBe(true);
});

test('pad: the ghost coming makes no rumble of its own (the Keeper\'s warning does)', async ({ page }) => {
    await fakePad(page);
    await page.addInitScript(() => {
        window.__rumbles = [];
        window.__pad.vibrationActuator = { playEffect: (type, p) => { window.__rumbles.push(p); return Promise.resolve('complete'); } };
    });
    await openGame(page);
    await ready(page);
    await stick(page, [0.9, 0, 0, 0]);
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.usingPad)).toBe(true);
    await stick(page, [0, 0, 0, 0]);
    await page.waitForTimeout(1000);
    const n = await page.evaluate(async () => {
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        window.__rumbles = [];
        for (let i = 0; i < 20; i++) { emit(EVENTS.GHOST_NEAR); await new Promise(r => setTimeout(r, 50)); }
        return window.__rumbles.length;
    });
    expect(n).toBe(0);
});

test('Space or A away from a door in a fight does nothing (no "Room Locked!"); at a door it says so', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { updateUse } = await import('/assets/js/modules/Entities.js');
        Globals.isRoomLocked = () => true;
        const said = () => Globals.floatingTexts.filter(t => /Room Locked/.test(t.text)).length;
        Globals.floatingTexts = [];
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2 });
        Globals.keys.Space = true; updateUse();
        const middle = said();
        const door = Object.entries(Globals.roomData.doors).find(([, d]) => d.active)[0];
        const w = Globals.canvas.width, h = Globals.canvas.height;
        Object.assign(Globals.player, { top: { x: w / 2, y: 30 }, bottom: { x: w / 2, y: h - 30 }, left: { x: 30, y: h / 2 }, right: { x: w - 30, y: h / 2 } }[door]);
        Globals.keys.Space = true; updateUse();
        return [middle, said()];
    });
    expect(r).toEqual([0, 1]);
});

test('your Wall Bounce is yours: enemy shots still stop at the walls; a refilled maze room keeps the controls the right way round', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const M = await import('/assets/js/modules/RoomModifiers.js');
        Globals.gun.Bullet = { ...(Globals.gun.Bullet || {}), wallBounce: true };
        Globals.roomFreezeUntil = 0;
        Globals.bullets = [{ x: 5, y: 300, vx: -5, vy: 0, life: 200, size: 4, ownerType: 'enemy', damage: 1 }];
        await new Promise(r => setTimeout(r, 300));
        const enemyShotGone = !Globals.bullets.some(b => b.ownerType === 'enemy');
        Object.assign(Globals.roomData, { modifier: 'backwards', debugTwist: true, cleared: false, refilled: false });
        const fresh = M.controlsReversed();
        Object.assign(Globals.roomData, { cleared: false, refilled: true });
        return { enemyShotGone, fresh, refilled: M.controlsReversed() };
    });
    expect(r).toEqual({ enemyShotGone: true, fresh: true, refilled: false });
});

test('on a pad no screen names a keyboard key: the unlock screen, the portal warning, the delete-save box; typing brings them back', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await playLevel(page, 1);
    await ready(page);
    // Some screens with key hints, open at once (the unlock screen's own markup, and two modals)
    await page.evaluate(() => {
        const u = document.createElement('div');
        u.innerHTML = '<div id="unlock-ok-btn">CONTINUE (Enter)</div>';
        document.body.appendChild(u);
    });
    const texts = () => page.evaluate(() => ({
        unlock: document.getElementById('unlock-ok-btn').textContent.trim(),
        proceed: [...document.querySelectorAll('#portalWarningModal button')][0].textContent.trim(),
        del: [...document.querySelectorAll('#newGameModal button')][0].textContent.trim().replace(/\s+/g, ' '),
    }));
    // Use the pad (a stick nudge)
    await page.evaluate(() => { window.__pad.axes = [0.9, 0, 0, 0]; });
    await expect.poll(texts).toEqual({ unlock: 'CONTINUE', proceed: 'PROCEED', del: 'DELETE' });
    await page.evaluate(() => { window.__pad.axes = [0, 0, 0, 0]; });
    // Type: the keys come back
    await page.keyboard.press('KeyQ');
    await expect.poll(texts).toEqual({ unlock: 'CONTINUE (Enter)', proceed: 'PROCEED (ENTER)', del: '(D) DELETE' });
});

test('pad: A on the end credits goes back to the menu, as a key does', async ({ page }) => {
    await fakePad(page);
    await openGame(page);
    await playLevel(page, 4);
    await ready(page);
    await page.evaluate(async () => {
        const UI = await import('/assets/js/modules/UI.js');
        UI.showCredits();
    });
    await page.waitForTimeout(1600); // (the credits ignore a press for a moment)
    await pressUntil(page, 0, () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { STATES } = await import('/assets/js/modules/Constants.js');
        return Globals.gameState !== STATES.CREDITS;
    }));
    await press(page, 0, false);
});
