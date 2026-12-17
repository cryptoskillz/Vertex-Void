const { test, expect } = require('@playwright/test');

test('the room editor lists every room folder and draws obstacles into the JSON', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/editor.html');
    await expect.poll(() => page.locator('#layoutPreset option').count()).toBeGreaterThan(3);

    // Rooms from every folder are listed
    await page.selectOption('#entityTypeSelector', 'room');
    await expect(page.locator('#entity-list')).toContainText('bosses/boss1');
    await expect(page.locator('#entity-list')).toContainText('shops/shop_1');
    await expect(page.locator('#entity-list')).toContainText('normal/1_angry_tank');

    // Drag out a wall
    await page.click('#obstacleTools button[data-tool="wall"]');
    const box = await page.locator('#editorCanvas').boundingBox();
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 260, { steps: 5 });
    await page.mouse.up();

    // Size variants and hardness
    await page.fill('#roomSizes', '600x450, 900x600');
    await page.dispatchEvent('#roomSizes', 'change');
    await page.fill('#roomHardness', '6');
    await page.dispatchEvent('#roomHardness', 'change');

    await page.evaluate(() => { navigator.clipboard.writeText = async () => { }; });
    await page.evaluate(() => window.exportJSON());
    const json = JSON.parse(await page.locator('#jsonOutput').inputValue());
    expect(json.obstacles).toEqual([{ type: 'wall', x: 300, y: 200, w: 100, h: 50 }]);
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
    await drag(300, 200, 400, 250);
    await page.click('#obstacleTools button[data-tool=""]');

    // Drag the corner: it grows, and its top-left corner stays put
    await page.mouse.move(box.x + 398, box.y + 248);
    expect(await cursor()).toBe('nwse-resize');
    await drag(398, 248, 500, 350);
    expect(await wall()).toEqual({ type: 'wall', x: 300, y: 200, w: 200, h: 150 });

    // Dragged past its top-left corner it stops at the minimum size
    await drag(500, 350, 250, 150);
    expect(await wall()).toEqual({ type: 'wall', x: 300, y: 200, w: 10, h: 10 });
    await drag(310, 210, 450, 300);
    expect(await wall()).toEqual({ type: 'wall', x: 300, y: 200, w: 150, h: 100 });

    // Dragging the middle still moves it
    await drag(375, 250, 425, 300);
    expect(await wall()).toEqual({ type: 'wall', x: 350, y: 250, w: 150, h: 100 });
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
    await page.mouse.move(box.x + 300, box.y + 200);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 250, { steps: 5 });
    await page.mouse.up();

    // Esc and a click elsewhere close it without changing anything
    await rightClick(350, 225);
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await rightClick(350, 225);
    await page.mouse.click(box.x + 600, box.y + 500);
    await expect(menu).toHaveCount(0);
    expect((await room()).obstacles.length).toBe(1);

    // Duplicate: one grid step away, and the copy is the one a drag picks up
    await rightClick(350, 225);
    await menu.getByText('Duplicate').click();
    expect((await room()).obstacles[1]).toEqual({ type: 'wall', x: 325, y: 225, w: 100, h: 50 });
    await page.mouse.move(box.x + 350, box.y + 235);
    await page.mouse.down();
    await page.mouse.move(box.x + 350, box.y + 385, { steps: 5 });
    await page.mouse.up();
    expect((await room()).obstacles).toEqual([
        { type: 'wall', x: 300, y: 200, w: 100, h: 50 }, { type: 'wall', x: 325, y: 375, w: 100, h: 50 }]);

    // Change type, then delete
    await rightClick(375, 400);
    await menu.getByText('Spikes').click();
    expect((await room()).obstacles[1].type).toBe('spike');
    await rightClick(350, 225);
    await menu.getByText('Delete').click();
    expect((await room()).obstacles.map(o => o.type)).toEqual(['spike']);

    // Enemies get Duplicate and Delete only
    await page.selectOption('#entityTypeSelector', 'enemy');
    await page.locator('#entity-list > *', { hasText: 'grunt' }).first().click();
    await page.mouse.click(box.x + 200, box.y + 400);
    await rightClick(200, 400);
    await expect(menu.locator('button')).toHaveText(['Duplicate', 'Delete']);
    await menu.getByText('Duplicate').click();
    expect((await room()).enemies.length).toBe(2);
    await rightClick(225, 425);
    await menu.getByText('Delete').click();
    expect((await room()).enemies.length).toBe(1);
    expect(errors).toEqual([]);
});
