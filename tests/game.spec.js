const { test, expect } = require('@playwright/test');
const { openGame, playLevel, pickUp, completeLevel, loadout } = require('./helpers');

test.describe('Game', () => {
    test('loads Level 0 without errors', async ({ page }) => {
        const errors = await openGame(page);
        await expect(page).toHaveTitle('Vertex Void');
        await expect.poll(() => page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            return { level: localStorage.getItem('rogue_current_level'), rooms: Object.keys(Globals.levelMap).length };
        })).toEqual({ level: 'json/levels/0.json', rooms: 1 });
        expect(errors).toEqual([]);
    });

    test('bomb survives the welcome screen (Level 2 -> 3)', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 2);
        await pickUp(page, 'rewards/items/bombs/normal.json');
        expect((await loadout(page)).bombType).toBe('normal');

        await completeLevel(page, { nextLevel: 'json/levels/3.json', welcomeScreen: true });
        await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));

        const after = await loadout(page);
        expect(after.bombType).toBe('normal');
        expect(after.bombName).toBe('normal bomb');
    });

    test('gun keeps modifiers through the welcome screen', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 2);
        await pickUp(page, 'rewards/items/guns/player/peashooter.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/pierce.json');

        await completeLevel(page, { nextLevel: 'json/levels/3.json', welcomeScreen: true });
        await page.evaluate(async () => (await import('/assets/js/modules/Game.js')).startGame(false));

        const after = await loadout(page);
        expect(after.gunType).toBe('peashooter');
        expect(after.pierce).toBe(true);
    });

    test('gun keeps modifiers between continuous levels (4 -> 5)', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        await pickUp(page, 'rewards/items/guns/player/peashooter.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/damage.json');
        const before = await loadout(page);

        await completeLevel(page, { nextLevel: 'json/levels/5.json', welcomeScreen: false });

        const after = await loadout(page);
        expect(after.gunType).toBe('peashooter');
        expect(after.damage).toBe(before.damage);
    });

    test('a dropped gun keeps its modifiers and its name', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        await pickUp(page, 'rewards/items/guns/player/360.json');
        await pickUp(page, 'rewards/items/modifiers/bullets/pierce.json');
        await pickUp(page, 'rewards/items/guns/player/shotgun.json');

        const dropped = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Entities.js');
            const item = Globals.groundItems.find(i => i.data.type === 'gun');
            const name = item.data.name;
            await E.pickupItem(item, 0);
            return { name, gunType: Globals.player.gunType, pierce: Globals.gun.Bullet.pierce };
        });
        expect(dropped.name).toBe('360 gun');
        expect(dropped.gunType).toBe('360');
        expect(dropped.pierce).toBe(true);
    });

    test('home door needs the house key, matrix door needs the matrix key', async ({ page }) => {
        await openGame(page);
        await playLevel(page, 4);
        const result = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Entities.js');
            const tryDoor = (lock, inv) => {
                Globals.enemies = [];
                Globals.roomData.doors = { left: { active: 1, locked: lock } };
                Object.assign(Globals.player.inventory, { houseKey: false, matrixKey: false }, inv);
                Object.assign(Globals.player, { x: 25, y: Globals.canvas.height / 2, lastMoveX: -1, lastMoveY: 0 });
                Globals.keys['Space'] = true;
                E.updateUse();
                return Globals.roomData.doors.left.locked;
            };
            return {
                homeWithHouseKey: tryDoor(2, { houseKey: true }),
                homeWithMatrixKey: tryDoor(2, { matrixKey: true }),
                matrixWithMatrixKey: tryDoor(3, { matrixKey: true }),
                matrixWithHouseKey: tryDoor(3, { houseKey: true }),
            };
        });
        expect(result).toEqual({ homeWithHouseKey: 0, homeWithMatrixKey: 2, matrixWithMatrixKey: 0, matrixWithHouseKey: 3 });
    });
});

test('N on the game over screen starts a new run', async ({ page }) => {
    await openGame(page);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const G = await import('/assets/js/modules/Game.js');
        Globals.player.hp = 0;
        G.gameOver();
    });
    await expect(page.locator('#overlay')).toBeVisible();
    const seedBefore = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed);
    await page.keyboard.press('KeyN');
    await expect.poll(() => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return Globals.gameState === 1 && !Globals.isInitializing && Globals.player.hp > 0;
    })).toBe(true);
    await expect(page.locator('#overlay')).toBeHidden();
    const seedAfter = await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.seed);
    expect(seedAfter).not.toBe(seedBefore);
});
