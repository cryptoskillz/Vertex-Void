const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel, pickUp } = require('./helpers');

// Turn the current room into a test room. Its one enemy stands still (and can't hurt) in a corner.
async function enterRoom(page, room) {
    await page.evaluate(async (room) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        Globals.canvas.width = room.width || 800; Globals.canvas.height = room.height || 600;
        Globals.roomData = { name: 'Test', hardness: 5, doors: {}, obstacles: [], width: 800, height: 600, enemies: [{ type: 'grunt', count: 1, x: 100, y: 100, moveType: { type: 'static', x: 100, y: 100 } }], ...room };
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: Globals.canvas.height / 2, roomX: 5, roomY: 5, vx: 0, vy: 0, invulnUntil: 0 });
        Globals.roomFreezeUntil = Date.now() - 5000;
        Globals.roomStartTime = Date.now() + 1e6; // no ghost
        E.spawnEnemies();
        Globals.enemies.forEach(e => { e.speed = 0; e.damage = 0; });
    }, room);
}

const look = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const p = Globals.player, el = document.getElementById('perfect');
    return { x: p.x, y: p.y, size: p.size, hp: p.hp, shrink: Globals.roomShrinkSize, cleared: !!Globals.roomData.cleared, state: Globals.gameState, banner: el.style.display === 'block' ? el.innerText.toUpperCase() : '' };
});

test('a backwards room reverses moving but not aiming, and says so', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(500);
    const walk = async (key) => {
        const a = await look(page);
        await page.keyboard.down(key); await page.waitForTimeout(250); await page.keyboard.up(key);
        const b = await look(page);
        return [Math.sign(Math.round(b.x - a.x)), Math.sign(Math.round(b.y - a.y))];
    };
    await enterRoom(page, {});
    expect(await walk('d')).toEqual([1, 0]);
    await enterRoom(page, { modifier: 'backwards' });
    await expect.poll(async () => (await look(page)).banner).toBe('CONTROLS REVERSED');
    expect(await walk('d')).toEqual([-1, 0]);
    expect(await walk('a')).toEqual([1, 0]);
    expect(await walk('w')).toEqual([0, 1]);
    expect(await walk('s')).toEqual([0, -1]);
    // Aim: the right arrow still shoots right
    await pickUp(page, 'rewards/items/guns/player/peashooter.json');
    await page.keyboard.down('ArrowRight');
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.bullets.some(b => b.vx > 0 && Math.abs(b.vy) < b.vx))).toBe(true);
    await page.keyboard.up('ArrowRight');
    expect(errors).toEqual([]);
});

test('levels hand modifiers out to normal rooms only, and they add 1 to the hardness', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { generateLevel } = await import('/assets/js/modules/Level.js');
        const { MODIFIERS } = await import('/assets/js/modules/RoomModifiers.js');
        const { roomHardness } = await import('/assets/js/modules/Rewards.js');
        const count = () => {
            let normal = 0, modified = 0, wrong = 0;
            const names = new Set();
            for (let i = 0; i < 60; i++) {
                generateLevel(Globals.gameData.NoRooms);
                Object.values(Globals.levelMap).forEach(({ roomData: r }) => {
                    if (!r._type || r._type === 'normal') { normal++; if (r.modifier) { modified++; names.add(r.modifier); } }
                    else if (r.modifier) wrong++;
                });
            }
            return { share: modified / normal, wrong, names: [...names].sort() };
        };
        const asShipped = count();
        Globals.gameData.modifierChance = 1;
        const always = count();
        delete Globals.gameData.modifierChance;
        const never = count();
        const name = Object.keys(MODIFIERS)[0];
        return {
            asShipped, always, never, all: Object.keys(MODIFIERS).sort(),
            hard: [{ hardness: 5 }, { hardness: 5, modifier: name }, { hardness: 10, modifier: name }, { hardness: 5, modifier: name, isBoss: true }, { hardness: 5, modifier: 'nope' },
            { hardness: 5, modifier: name, enemies: [{ type: 'grunt', count: 1 }], rush: { waves: 3 } }].map(x => roomHardness(x)),
        };
    });
    expect(r.asShipped.share).toBeGreaterThan(0.07);
    expect(r.asShipped.share).toBeLessThan(0.25);
    expect(r.always).toEqual({ share: 1, wrong: 0, names: r.all });
    expect(r.never).toEqual({ share: 0, wrong: 0, names: [] });
    expect(r.hard).toEqual([5, 6, 10, 5, 5, 8]);
});

test('the room editor sets the modifier', async ({ page }) => {
    await page.goto('/editor.html');
    await expect(page.locator('#rewardPreview')).toContainText('Perfect:');
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const room = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue());
    };
    await page.fill('#roomHardness', '5');
    await page.dispatchEvent('#roomHardness', 'change');
    await page.selectOption('#roomModifier', 'backwards');
    expect((await room()).modifier).toBe('backwards');
    await expect(page.locator('#rewardPreview')).toContainText('Hardness 6');
    await page.selectOption('#roomModifier', '');
    expect((await room()).modifier).toBeUndefined();
});
