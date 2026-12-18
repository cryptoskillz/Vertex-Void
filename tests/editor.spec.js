const { test, expect } = require('@playwright/test');

// The standard room is 1280 x 720: a big window shows it full size beside the sidebar
test.use({ viewport: { width: 1920, height: 1080 } });
const { openGame, playLevel } = require('./helpers');

test('the room editor lists every room folder and draws obstacles into the JSON', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/editor.html');
    await expect.poll(() => page.locator('#layoutPreset option').count()).toBeGreaterThan(3);

    // Rooms from every folder are listed
    await page.selectOption('#entityTypeSelector', 'room');
    await expect(page.locator('#entity-list')).toContainText('bosses/boss1');
    await expect(page.locator('#entity-list')).toContainText('shops/shop_1');
    await expect(page.locator('#entity-list')).toContainText('normal/01_angry_tanks');

    // Drag out a wall
    await page.click('#obstacleTools button[data-tool="wall"]');
    const box = await page.locator('#editorCanvas').boundingBox();
    await page.mouse.move(box.x + 320, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 440, box.y + 280, { steps: 5 });
    await page.mouse.up();

    // Size variants and hardness
    await page.fill('#roomSizes', '600x450, 900x600');
    await page.dispatchEvent('#roomSizes', 'change');
    await page.fill('#roomHardness', '6');
    await page.dispatchEvent('#roomHardness', 'change');

    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    await page.evaluate(() => window.exportJSON());
    const json = JSON.parse(await page.locator('#jsonOutput').inputValue());
    expect(json.obstacles).toEqual([{ type: 'wall', x: 320, y: 200, w: 120, h: 80 }]); // on the 40px tile grid
    expect(json.sizes).toEqual([[600, 450], [900, 600]]);
    expect(json.hardness).toBe(6);
    expect(json.item).toBeUndefined(); // drops come from hardness
    await expect(page.locator('#rewardPreview')).toContainText('Hardness 6');
    await expect(page.locator('#rewardPreview')).toContainText('Perfect:');

    // Custom drops (like the treasure room) are written to the room
    await page.locator('summary', { hasText: 'Rewards' }).click();
    await page.check('#roomCustomDrops');
    await page.fill('#dropLegendaryCount', '1');
    await page.fill('#dropLegendaryChance', '0.35');
    await page.dispatchEvent('#dropLegendaryChance', 'change');
    await page.evaluate(() => window.exportJSON());
    const custom = JSON.parse(await page.locator('#jsonOutput').inputValue());
    expect(custom.item.legendary.dropChance).toBe(0.35);
    await expect(page.locator('#rewardPreview')).toContainText('legendary 35%');
    await page.uncheck('#roomCustomDrops');

    // A preset replaces the obstacles
    await page.selectOption('#layoutPreset', 'cross');
    await page.evaluate(() => window.applyLayoutPreset());
    await page.evaluate(() => window.exportJSON());
    const crossed = JSON.parse(await page.locator('#jsonOutput').inputValue());
    expect(crossed.obstacles.length).toBe(4);

    expect(errors).toEqual([]);
});

test('obstacles are resized by their corner, moved by their middle, and stay in the room', async ({ page }) => {
    await page.goto('/editor.html');
    await expect.poll(() => page.locator('#layoutPreset option').count()).toBeGreaterThan(3);
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const box = await page.locator('#editorCanvas').boundingBox();
    const drag = async (x0, y0, x1, y1) => {
        await page.mouse.move(box.x + x0, box.y + y0);
        await page.mouse.down();
        await page.mouse.move(box.x + x1, box.y + y1, { steps: 5 });
        await page.mouse.up();
    };
    const wall = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue()).obstacles?.[0];
    };
    const cursor = () => page.locator('#editorCanvas').evaluate(c => c.style.cursor);

    await page.click('#obstacleTools button[data-tool="wall"]');
    await drag(320, 200, 440, 240);
    await page.click('#obstacleTools button[data-tool=""]');

    // Drag the corner: it grows, and its top-left corner stays put
    await page.mouse.move(box.x + 438, box.y + 238);
    expect(await cursor()).toBe('nwse-resize');
    await drag(438, 238, 520, 360);
    expect(await wall()).toEqual({ type: 'wall', x: 320, y: 200, w: 200, h: 160 });

    // Dragged past its top-left corner it stops at the minimum size
    await drag(520, 360, 250, 150);
    expect(await wall()).toEqual({ type: 'wall', x: 320, y: 200, w: 10, h: 10 });
    await drag(330, 210, 440, 320);
    expect(await wall()).toEqual({ type: 'wall', x: 320, y: 200, w: 120, h: 120 });

    // Dragging the middle still moves it
    await drag(380, 260, 420, 300);
    expect(await wall()).toEqual({ type: 'wall', x: 360, y: 240, w: 120, h: 120 });
    expect(await cursor()).toBe('');
});

test('the right-click menu duplicates, retypes and deletes obstacles and enemies', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/editor.html');
    await expect.poll(() => page.locator('#layoutPreset option').count()).toBeGreaterThan(3);
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const box = await page.locator('#editorCanvas').boundingBox();
    const room = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue());
    };
    const menu = page.locator('#contextMenu');
    const rightClick = (x, y) => page.mouse.click(box.x + x, box.y + y, { button: 'right' });

    await page.click('#obstacleTools button[data-tool="wall"]');
    await page.mouse.move(box.x + 320, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 440, box.y + 240, { steps: 5 });
    await page.mouse.up();

    // Esc and a click elsewhere close it without changing anything
    await rightClick(360, 220);
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await rightClick(360, 220);
    await page.mouse.click(box.x + 600, box.y + 500);
    await expect(menu).toHaveCount(0);
    expect((await room()).obstacles.length).toBe(1);

    // Duplicate: one grid step away, and the copy is the one a drag picks up
    await rightClick(360, 220);
    await menu.getByText('Duplicate').click();
    expect((await room()).obstacles[1]).toEqual({ type: 'wall', x: 360, y: 240, w: 120, h: 40 });
    await page.mouse.move(box.x + 380, box.y + 250);
    await page.mouse.down();
    await page.mouse.move(box.x + 380, box.y + 400, { steps: 5 });
    await page.mouse.up();
    expect((await room()).obstacles).toEqual([
        { type: 'wall', x: 320, y: 200, w: 120, h: 40 }, { type: 'wall', x: 360, y: 400, w: 120, h: 40 }]);

    // Change type, then delete
    await rightClick(400, 420);
    await menu.getByText('Spikes').click();
    expect((await room()).obstacles[1].type).toBe('spike');
    await rightClick(360, 220);
    await menu.getByText('Delete').click();
    expect((await room()).obstacles.map(o => o.type)).toEqual(['spike']);

    // Enemies get Duplicate and Delete only
    await page.selectOption('#entityTypeSelector', 'enemy');
    await page.locator('#entity-list > *', { hasText: 'grunt' }).first().click();
    await page.mouse.click(box.x + 220, box.y + 420); // a tile centre: enemies snap to them
    await rightClick(220, 420);
    await expect(menu.locator('button')).toHaveText(['Duplicate', 'Delete']);
    await menu.getByText('Duplicate').click();
    expect((await room()).enemies.length).toBe(2);
    await rightClick(260, 460);
    await menu.getByText('Delete').click();
    expect((await room()).enemies.length).toBe(1);
    expect(errors).toEqual([]);
});

test('the selected enemy panel sets its variant, look and stats, and the game spawns it that way', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/editor.html');
    await expect.poll(() => page.locator('#entity-list > *').count()).toBeGreaterThan(5);
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    const gameJson = await (await page.request.get('/json/game.json')).json();
    const box = await page.locator('#editorCanvas').boundingBox();
    const enemies = async () => {
        await page.evaluate(() => window.exportJSON());
        return JSON.parse(await page.locator('#jsonOutput').inputValue()).enemies;
    };
    const place = async (name, x, y) => {
        await page.selectOption('#entityTypeSelector', 'enemy');
        await page.locator('#entity-list > *', { hasText: name }).first().click();
        await page.mouse.click(box.x + x, box.y + y);
    };
    const number = async (id, v) => { await page.fill(id, v); await page.dispatchEvent(id, 'change'); };
    const drawnAt = (x, y) => page.locator('#editorCanvas').evaluate((c, [x, y]) => [...c.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);

    // The lists come from the game's own data
    await place('grunt', 220, 220); // (tile centres: enemies snap to them)
    const values = id => page.locator(id + ' option').evaluateAll(os => os.map(o => o.value));
    expect((await values('#selEnVariant')).slice(2)).toEqual(gameJson.enemyConfig.variants);
    expect((await values('#selEnShape')).slice(2)).toEqual(gameJson.enemyConfig.shapes);
    // Untouched, nothing is added to the entry
    expect(await enemies()).toEqual([{ type: 'grunt', count: 1, moveType: { type: 'track', x: 0, y: 0 } }]);

    // Variant and shape; blank numbers show what the variant gives
    await page.selectOption('#selEnVariant', 'large');
    await page.selectOption('#selEnShape', 'hexagon');
    await expect(page.locator('#selEnSize')).toHaveAttribute('placeholder', '37.5');
    await expect(page.locator('#selEnHp')).toHaveAttribute('placeholder', '3');
    // Size, health, speed, colour, mood
    await number('#selEnSize', '60');
    await number('#selEnHp', '9');
    await number('#selEnSpeed', '0.5');
    await page.selectOption('#selEnColour', '#3498db');
    await page.selectOption('#selEnMood', 'always');
    expect((await enemies())[0]).toEqual({
        type: 'grunt', count: 1, moveType: { type: 'track', x: 0, y: 0 }, variant: 'large', shape: 'hexagon', alwaysAngry: true,
        modifiers: { size: 60, hp: 9, speed: 0.5, color: '#3498db' },
    });
    // It is drawn that big and in that colour (60 is the radius)
    expect(await drawnAt(250, 210)).toEqual([52, 152, 219]);

    // Blank puts a field back to the default and takes it out of the JSON
    await number('#selEnSpeed', '');
    expect((await enemies())[0].modifiers).toEqual({ size: 60, hp: 9, color: '#3498db' });

    // A turret stands where it was put; random variants; a gauntlet's own settings; a boss the game can find
    await place('tank', 420, 420);
    await page.selectOption('#selEnVariant', 'turret');
    await place('grunt', 540, 220);
    await page.selectOption('#selEnVariant', '*random*');
    await page.selectOption('#selEnShape', '*random*');
    await place('gauntlet', 620, 420);
    await number('#selSpInterval', '1500');
    await page.selectOption('#selSpType', 'tank');
    await place('boss5', 660, 140);
    const list = await enemies();
    expect(list[1]).toEqual({ type: 'tank', count: 1, variant: 'turret', moveType: { type: 'static', x: 420, y: 420 } }); // a tile centre
    expect(list[2]).toMatchObject({ randomiseVariant: true, randomiseShape: true });
    expect(list[3].modifiers).toEqual({ spawner: { spawnInterval: 1500, maxMinions: 6, spawns: ['tank'] } });
    expect(list[4].type).toBe('boss5');

    // Read back from JSON, selecting it shows the same values, and editing one leaves the rest alone
    // (only the two that stand still: the others get a random spot when loaded, maybe on top of them)
    const json = JSON.stringify({ ...JSON.parse(await page.locator('#jsonOutput').inputValue()), enemies: [list[1], list[3]] });
    await page.evaluate(json => { navigator.clipboard.readText = async () => json; return window.loadFromClipboard(); }, json);
    await page.mouse.click(box.x + 420, box.y + 420);
    await expect(page.locator('#selEnVariant')).toHaveValue('turret');
    await page.mouse.click(box.x + 620, box.y + 420);
    await expect(page.locator('#selSpType')).toHaveValue('tank');
    await number('#selEnHp', '20');
    expect((await enemies())[1].modifiers).toEqual({ hp: 20, spawner: { spawnInterval: 1500, maxMinions: 6, spawns: ['tank'] } });
    expect(errors).toEqual([]);

    // The game makes exactly that
    await openGame(page);
    await playLevel(page, 5);
    const made = await page.evaluate(async (list) => {
        const E = await import('/assets/js/modules/Enemies.js');
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.enemies = [];
        const out = list.map(g => E.spawnGroup(g, 0)[0]);
        Globals.enemies = [];
        const still = JSON.parse(JSON.stringify(out));
        return still.map(e => e && { id: e.templateId, variant: e.variant, size: e.size, hp: e.hp, color: e.color, shape: e.shape, mode: e.mode, move: e.moveType?.type ?? e.moveType, every: e.spawner?.spawnInterval, base: e.baseStats?.size });
    }, list);
    expect(made[0]).toMatchObject({ id: 'grunt', variant: 'large', size: 60, hp: 9, color: '#3498db', shape: 'hexagon', mode: 'angry', base: 60 });
    expect(made[1]).toMatchObject({ variant: 'turret', size: 35 });
    expect(made[3].every).toBe(1500);
    expect(made[4].id).toBe('boss5');
});
