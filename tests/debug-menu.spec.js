// The debug menu's room and level lists: grouped, named, searchable (Debug.js)
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('Go to Room lists every room by kind, with names, hardness and files, and the search narrows it', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    await page.locator('#debug-toggle').click();
    await page.locator('#debug-tabs [data-page="spawnRoom"]').click();
    const groups = page.locator('#debug-pick optgroup');
    await expect(groups.first()).toBeAttached({ timeout: 10000 });
    const labels = await groups.evaluateAll(gs => gs.map(g => g.label.replace(/ \(\d+\)$/, '')));
    expect(labels).toEqual(['Start and special rooms', 'Normal rooms', 'Grid layouts', 'Puzzle rooms', 'Boss rooms', 'Shops', 'Secret rooms']);
    const all = await page.locator('#debug-pick option').allInnerTexts();
    expect(all.some(t => t.includes('Level 6 boss · Echo') && t.includes('(bosses/boss6)'))).toBe(true);
    expect(all.some(t => t.includes('Level 12 boss · boss rush'))).toBe(true); // (in the order you play them)
    expect(all.some(t => t.includes('Angry Tanks · hard 8') && t.includes('(normal/01_angry_tanks)'))).toBe(true);
    expect(all.some(t => t.includes('Item Room') && t.includes('(special/item)'))).toBe(true);
    expect(all.filter(t => t.includes('(layouts/')).length).toBeGreaterThanOrEqual(30);
    // Boss rooms come in level order
    const bosses = all.filter(t => t.includes('(bosses/') && /^Level \d+/.test(t)).map(t => +t.match(/^Level (\d+)/)[1]);
    expect(bosses).toEqual([...bosses].sort((a, b) => a - b));

    await page.fill('#debug-search', 'echo');
    await expect(page.locator('#debug-pick option')).toHaveCount(2); // Echo's room and Echo Snr's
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
    await page.locator('#debug-tabs [data-page="level"]').click();
    await expect(page.locator('#debug-pick option').first()).not.toHaveText('Loading...', { timeout: 10000 });
    const all = await page.locator('#debug-pick option').allInnerTexts();
    expect(all.length).toBe(14);
    // In the order you play them: an ordinary level between each pair of special ones
    expect(all[12]).toBe('12. Boss Rush');
    expect(all[6]).toContain('boss: Echo');
    expect(all[7]).toContain('boss: Halo, the Elder Warden');
    expect(all[8]).toBe('8. Ghost Chase');
    expect(all[9]).toContain('boss: Vertigo, the Room Twister');
    expect(all[11]).toContain('boss: Echo Snr');
    expect(errors).toEqual([]);
});

test('Room Twist lists every twist and mixed twist, and puts the one you pick on the room you are in', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 1);
    await page.locator('#debug-toggle').click();
    await page.locator('#debug-tabs [data-page="twist"]').click();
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

test('debug keys: Ctrl+number opens a page (straight into its search), Ctrl+letter does a tool, Esc gives the keys back', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 2);
    await page.waitForTimeout(800);
    const panel = page.locator('#debug-panel');
    await expect(panel).toBeHidden();
    // Ctrl+8: the menu opens on Room Twist, with the cursor in the search box
    await page.keyboard.press('Control+8');
    await expect(panel).toBeVisible();
    await expect(page.locator('#debug-tabs button.on')).toHaveAttribute('data-page', 'twist');
    await expect(page.locator('#debug-search')).toBeFocused();
    await expect(page.locator('#debug-pick option').first()).toBeAttached();
    await page.keyboard.type('lost');
    await expect(page.locator('#debug-pick option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.roomData.modifier)).toBe('lost');
    // Esc: out of the search box, and the game has the keys again
    await page.keyboard.press('Escape');
    await expect(page.locator('#debug-search')).not.toBeFocused();
    // Ctrl+G: god mode, with a note to say so; the Tools page shows it too
    await page.keyboard.press('Control+g');
    await expect(page.locator('#debug-toast')).toHaveText('GOD MODE ON');
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.gameData.debug.godMode)).toBe(true);
    await page.keyboard.press('Control+1');
    await expect(page.getByText('GOD MODE (ON)')).toBeVisible();
    await expect(page.locator('.debug-keys')).toContainText('open a page');
    await expect(page.locator('.debug-row', { hasText: 'CLEAR THE ROOM' }).locator('kbd')).toHaveText('^K');
    // Ctrl+K: everything in the room dies
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.enemies.filter(e => !e.isDead).length)).toBeGreaterThan(0);
    await page.keyboard.press('Control+k');
    await expect.poll(() => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.enemies.filter(e => !e.isDead && e.type !== 'ghost').length)).toBe(0);
    // Ctrl+H: back to full health
    await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); Globals.player.hp = 1; });
    await page.keyboard.press('Control+h');
    expect(await page.evaluate(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.player.hp === Globals.player.maxHp; })).toBe(true);
    // The page is remembered next time the menu opens
    await page.keyboard.press('Control+6');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Backquote');
    await expect(panel).toBeHidden();
    await page.keyboard.press('Backquote');
    await expect(page.locator('#debug-tabs button.on')).toHaveAttribute('data-page', 'spawnRoom');
    expect(errors).toEqual([]);
});

test('the game starts with the debug window left on its Spawn Item page (it used to stop at a blank title)', async ({ page }) => {
    await page.addInitScript(() => { if (!sessionStorage.getItem('vv_seeded')) { localStorage.setItem('vv_debug_page', 'spawn'); sessionStorage.setItem('vv_seeded', '1'); } });
    const errors = await openGame(page);
    await playLevel(page, 1);
    expect(errors.filter(e => /forEach|Error starting/.test(e))).toEqual([]);
    await expect.poll(() => page.locator('#debug-form select option').count(), { timeout: 10000 }).toBeGreaterThan(5);
});
