// The debug menu's room and level lists: grouped, named, searchable (Debug.js)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('Go to Room lists every room by kind, with names, hardness and files, and the search narrows it', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    await page.locator('#debug-toggle').click();
    await page.selectOption('#debug-select', 'spawnRoom');
    const groups = page.locator('#debug-pick optgroup');
    await expect(groups.first()).toBeAttached({ timeout: 10000 });
    const labels = await groups.evaluateAll(gs => gs.map(g => g.label.replace(/ \(\d+\)$/, '')));
    expect(labels).toEqual(['Start and special rooms', 'Normal rooms', 'Grid layouts', 'Boss rooms', 'Shops', 'Secret rooms']);
    const all = await page.locator('#debug-pick option').allInnerTexts();
    expect(all.some(t => t.includes('Level 6 boss · Echo') && t.includes('(bosses/boss6)'))).toBe(true);
    expect(all.some(t => t.includes('Level 9 boss · boss rush'))).toBe(true);
    expect(all.some(t => t.includes('Angry Tanks · hard 8') && t.includes('(normal/01_angry_tanks)'))).toBe(true);
    expect(all.some(t => t.includes('Item Room') && t.includes('(special/item)'))).toBe(true);
    expect(all.filter(t => t.includes('(layouts/')).length).toBeGreaterThanOrEqual(30);
    // Boss rooms come in level order
    const bosses = all.filter(t => t.includes('(bosses/') && /^Level \d+/.test(t)).map(t => +t.match(/^Level (\d+)/)[1]);
    expect(bosses).toEqual([...bosses].sort((a, b) => a - b));

    await page.fill('#debug-search', 'echo');
    await expect(page.locator('#debug-pick option')).toHaveCount(1);
    await page.fill('#debug-search', 'corridor easy');
    const found = await page.locator('#debug-pick option').allInnerTexts();
    expect(found.length).toBeGreaterThan(0);
    found.forEach(t => expect(t).toMatch(/corridor.*easy/));

    // Enter goes there
    await page.fill('#debug-search', 'angry tanks');
    await page.press('#debug-search', 'Enter');
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.roomData?.name), { timeout: 10000 }).toBe('Angry Tanks');
    expect(errors).toEqual([]);
});

test('Go to Level lists the levels by number and name, with their bosses', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    await page.locator('#debug-toggle').click();
    await page.selectOption('#debug-select', 'level');
    await expect(page.locator('#debug-pick option').first()).not.toHaveText('Loading...', { timeout: 10000 });
    const all = await page.locator('#debug-pick option').allInnerTexts();
    expect(all.length).toBe(11);
    expect(all[9]).toBe('9. Boss Rush');
    expect(all[6]).toContain('boss: Echo');
    expect(errors).toEqual([]);
});

test('Room Twist lists every twist and mixed twist, and puts the one you pick on the room you are in', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    await page.locator('#debug-toggle').click();
    await page.selectOption('#debug-select', 'twist');
    const groups = page.locator('#debug-pick optgroup');
    await expect(groups.first()).toBeAttached({ timeout: 10000 });
    expect(await groups.evaluateAll(gs => gs.map(g => g.label.replace(/ \(\d+\)$/, '')))).toEqual(['Twists', 'Mixed twists']);
    const values = await page.locator('#debug-pick option').evaluateAll(os => os.map(o => o.value));
    ['mirror', 'scroll', 'blizzard', 'seasick', 'lost', 'funhouse', 'dark', 'spiral'].forEach(n => expect(values).toContain(n));
    await page.fill('#debug-search', 'funhouse');
    await page.locator('#debug-search').press('Enter');
    await expect.poll(() => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const X = await import('/assets/js/modules/ModifierEffects.js');
        return [Globals.roomData.modifier, Globals.enemies.length > 0, X.isMirroring()];
    }), { timeout: 5000 }).toEqual(['funhouse', true, true]);
    // Scroll grows the room
    await page.fill('#debug-search', 'scroll');
    await page.locator('#debug-search').press('Enter');
    await expect.poll(() => page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        return [Globals.roomData.modifier, Globals.canvas.width, !!Globals.canvas.dataset.view];
    }), { timeout: 5000 }).toEqual(['scroll', 2560, true]);
    expect(errors).toEqual([]);
});
