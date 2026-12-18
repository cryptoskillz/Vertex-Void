// Ghost rooms: now and then the ghost brings a room modifier in with her, and it goes when she does
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('rolling a ghost twist: the chance, the list, and the rooms that never get one', async ({ page }) => {
    const errors = await openGame(page);
    const r = await page.evaluate(async () => {
        const M = await import('/assets/js/modules/RoomModifiers.js');
        const roll = (room, ghost, rnd = () => 0) => M.rollGhostModifier(room, ghost, rnd).ghostModifier || null;
        return {
            always: roll({ type: 'normal' }, { modifierChance: 1, modifiers: ['wave'] }),
            never: roll({ type: 'normal' }, { modifierChance: 0 }),
            defaults: roll({ type: 'normal' }, undefined, () => 0.05),
            defaultMiss: roll({ type: 'normal' }, undefined, () => 0.5),
            unknownNames: roll({ type: 'normal' }, { modifierChance: 1, modifiers: ['nope'] }),
            ownModifier: roll({ type: 'normal', modifier: 'squeeze' }, { modifierChance: 1 }),
            boss: roll({ type: 'normal', isBoss: true }, { modifierChance: 1 }),
            secret: roll({ type: 'normal', isSecret: true }, { modifierChance: 1 }),
            trophy: roll({ type: 'trophy' }, { modifierChance: 1 }),
            upgrade: roll({ type: 'upgrade' }, { modifierChance: 1, modifiers: ['rotate'] }),
            list: M.GHOST_MODIFIERS, chance: M.GHOST_MODIFIER_CHANCE,
            // Without the ghost in the room, the twist does nothing
            idle: M.roomModifier({ type: 'normal', ghostModifier: 'wave' }),
        };
    });
    expect(r).toMatchObject({ always: 'wave', never: null, defaults: 'rotate', defaultMiss: null, unknownNames: null, ownModifier: null, boss: null, secret: null, trophy: null, upgrade: 'rotate', idle: null, chance: 0.1 });
    expect(r.list).not.toContain('squeeze');
    expect(errors).toEqual([]);
});

test('when the ghost turns up she can bring a twist, it shows its banner, and it goes when she does', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const normal = c => {
            const d = Globals.levelMap[c].roomData;
            return !d.isBoss && !d.isSecret && !d.rush && (d.enemies || []).length > 0 && !['shop', 'start', 'trophy', 'home', 'matrix'].includes(d.type) && !['trophy', 'home', 'matrix'].includes(d._type);
        };
        const coord = Object.keys(Globals.levelMap).find(c => c !== '0,0' && normal(c));
        const [x, y] = coord.split(',').map(Number);
        Object.assign(Globals.levelMap[coord], { cleared: true, savedEnemies: null, haunted: false });
        const room = Globals.levelMap[coord].roomData;
        Object.assign(room, { cleared: true, enemies: [], modifier: undefined, ghostModifier: undefined, type: 'normal', _type: undefined });
        Globals.roomData = room;
        Globals.enemies = [];
        Globals.ghostSpawned = false;
        Globals.ghostEntry = null;
        Object.assign(Globals.player, { roomX: x, roomY: y, x: 100, y: 100, invulnUntil: Date.now() + 1e6 });
        Globals.gameData.ghost = { spawn: true, roomGhostTimer: 300, roomFollow: true, modifierChance: 1, modifiers: ['wobble'] };
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.roomStartTime = Date.now();
    });
    const look = () => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { roomModifier } = await import('/assets/js/modules/RoomModifiers.js');
        const el = document.getElementById('perfect');
        return {
            ghost: Globals.enemies.some(e => e.type === 'ghost' && !e.isDead),
            twist: Globals.roomData.ghostModifier || null,
            modifier: roomModifier(),
            sway: /rotate\(/.test(Globals.canvas.style.transform),
            banner: el.style.display === 'block' ? el.innerText.toUpperCase() : '',
        };
    });
    await expect.poll(async () => (await look()).ghost, { timeout: 8000 }).toBe(true);
    expect(await look()).toMatchObject({ twist: 'wobble', modifier: 'wobble' });
    await expect.poll(async () => (await look()).banner, { timeout: 8000 }).toBe('STEADY NOW');
    await expect.poll(async () => (await look()).sway, { timeout: 8000 }).toBe(true);
    // She goes: the room settles, but stays marked for the next time she comes back
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.enemies = [];
        Globals.gameData.ghost.spawn = false;
    });
    await expect.poll(async () => (await look()).sway, { timeout: 4000 }).toBe(false);
    expect(await look()).toMatchObject({ twist: 'wobble', modifier: null });
    expect(errors).toEqual([]);
});
