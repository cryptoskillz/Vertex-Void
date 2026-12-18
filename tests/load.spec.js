// Loading: game.html fetches every module and the first JSON up front, and a curtain hides the old room
const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
const { openGame, playLevel } = require('./helpers');

test('game.html preloads every module and the first JSON files, and they all exist', () => {
    const root = path.join(__dirname, '..');
    const html = fs.readFileSync(path.join(root, 'game.html'), 'utf8');
    const preloaded = [...html.matchAll(/<link rel="(?:module)?preload" href="([^"]+)"/g)].map(m => m[1]);
    const modules = fs.readdirSync(path.join(root, 'assets/js/modules')).filter(f => f.endsWith('.js'));
    modules.forEach(m => expect(preloaded, m).toContain(`assets/js/modules/${m}`));
    preloaded.forEach(p => expect(fs.existsSync(path.join(root, p)), p).toBe(true));
});

test('the first JSON comes from the preload, not a second fetch', async ({ page }) => {
    await openGame(page);
    const loads = await page.evaluate(() => performance.getEntriesByType('resource').filter(e => e.name.endsWith('/json/levels/0.json')).map(e => e.initiatorType));
    expect(loads).toEqual(['link']);
});

test('a restart drops the curtain at once, so the old room never shows, and lifts it once play starts', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 4);
    const shutAtOnce = await page.evaluate(async () => {
        const G = await import('/assets/js/modules/Game.js');
        G.restartGame(false);
        await new Promise(r => setTimeout(r, 0));
        const el = document.getElementById('curtain');
        return el.classList.contains('shut') && getComputedStyle(el).opacity === '1';
    });
    expect(shutAtOnce).toBe(true);
    await page.waitForFunction(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return Globals.gameState === 1 && !Globals.isInitializing; });
    await expect(page.locator('#curtain')).not.toHaveClass(/shut/);
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.getElementById('curtain')).opacity)).toBe('0');
    expect(errors).toEqual([]);
});
