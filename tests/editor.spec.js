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

    // A preset replaces the obstacles
    await page.selectOption('#layoutPreset', 'cross');
    await page.evaluate(() => window.applyLayoutPreset());
    await page.evaluate(() => window.exportJSON());
    const crossed = JSON.parse(await page.locator('#jsonOutput').inputValue());
    expect(crossed.obstacles.length).toBe(4);

    expect(errors).toEqual([]);
});
