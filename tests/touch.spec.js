// The touch controls (Touch.js) on a phone held sideways
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

const PHONE = { viewport: { width: 844, height: 340 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
const game = (page, fn, arg) => page.evaluate(`(async () => { const { Globals } = await import('/assets/js/modules/Globals.js'); return (${fn})(Globals, ${JSON.stringify(arg ?? null)}); })()`);
const keys = page => game(page, G => Object.keys(G.keys).filter(k => G.keys[k]).sort());
const state = page => game(page, G => G.gameState);
// Real fingers, more than one at a time: [x, y, id]
async function fingers(page) {
    const cdp = await page.context().newCDPSession(page);
    return (type, pts = []) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id })) });
}
async function inPlay(page, level = 1) {
    await openGame(page);
    await playLevel(page, level);
    await expect(page.locator('#touch-ui')).toHaveClass(/on/);
    await page.waitForTimeout(400);
}

test.describe('on a phone', () => {
    test.use(PHONE);

    test('left thumb moves while the right one shoots, and letting go stops both', async ({ page }) => {
        const errors = await openGame(page);
        await playLevel(page, 1);
        await page.waitForTimeout(400);
        const touch = await fingers(page);
        await touch('touchStart', [[120, 250, 1]]);
        await touch('touchStart', [[120, 250, 1], [700, 250, 2]]);
        await touch('touchMove', [[160, 250, 1], [725, 225, 2]]);
        await expect.poll(() => keys(page)).toEqual(['ArrowRight', 'ArrowUp', 'KeyD']);
        // Pulled far past the edge, then back a little: the stick came along, so it turns at once
        await touch('touchMove', [[300, 250, 1], [725, 225, 2]]);
        await touch('touchMove', [[220, 250, 1], [725, 225, 2]]);
        await expect.poll(() => keys(page)).toEqual(['ArrowRight', 'ArrowUp', 'KeyA']);
        await touch('touchEnd', [[725, 225, 2]]);
        await touch('touchEnd');
        await expect.poll(() => keys(page)).toEqual([]);
        expect(errors).toEqual([]);
    });

    test('the quickest tap on a button counts: USE, BOMB and pause', async ({ page }) => {
        await inPlay(page);
        await page.evaluate(() => { window.__downs = []; window.addEventListener('keydown', e => window.__downs.push(e.code)); });
        await expect(page.locator('.touch-bomb')).toBeHidden(); // not until you have had one
        await game(page, G => { G.player.inventory.bombs = 2; });
        await expect(page.locator('.touch-bomb i')).toHaveText('2');
        await page.tap('.touch-use');
        await page.tap('.touch-bomb');
        await expect.poll(() => page.evaluate(() => window.__downs.join())).toBe('Space,KeyB');
        await page.tap('.touch-pause');
        await expect.poll(() => state(page)).toBe(3); // GAMEMENU
        await expect(page.locator('#touch-ui')).not.toHaveClass(/on/);
        await expect(page.locator('#continueBtn')).toHaveText('Continue'); // no key named
        await expect(page.locator('.pad-focus')).toHaveCount(0);
        await page.tap('#continueBtn');
        await expect.poll(() => state(page)).toBe(1);
    });

    test('the room, the HUD and the menus fit on the screen', async ({ page }) => {
        await inPlay(page);
        const inside = async sel => {
            const b = await page.locator(sel).boundingBox();
            expect(b.x, sel).toBeGreaterThanOrEqual(0); expect(b.y, sel).toBeGreaterThanOrEqual(0);
            expect(b.x + b.width, sel).toBeLessThanOrEqual(844); expect(b.y + b.height, sel).toBeLessThanOrEqual(340);
            return b;
        };
        const room = await inside('#gameCanvas');
        expect(room.height).toBeGreaterThan(290); // nearly the whole height
        for (const b of ['.touch-use', '.touch-pause']) expect((await inside(b)).x, b).toBeGreaterThan(room.x + room.width - 10);
        await page.tap('.touch-pause');
        await expect(page.locator('#continueBtn')).toBeVisible();
        for (const b of ['#continueBtn', '#restartBtn', '#newRunBtn', '#menuBtn']) await inside(b);
    });

    test('the title screen is tapped: sound, delete save (and back), then start', async ({ page }) => {
        // The title screen is turned off in game.json just now: turn it (and the character pick) on
        await page.route('**/json/game.json', async route => {
            const data = await (await route.fetch()).json();
            await route.fulfill({ json: { ...data, showWelcome: true, showCharacterSelect: true, soundEffects: true } });
        });
        await page.goto('/game.html');
        await expect(page.locator('#welcome')).toBeVisible();
        await page.evaluate(async () => {
            const { KEYS } = await import('/assets/js/modules/Storage.js');
            localStorage.setItem(KEYS.UNLOCKS, '{"x":{}}');
            (await import('/assets/js/modules/UI.js')).updateWelcomeScreen();
        });
        await expect(page.locator('#welcome')).toContainText('Tap to continue');
        await expect(page.locator('#welcome')).not.toContainText('Press');
        await page.waitForTimeout(600);
        const muted = await game(page, G => G.sfxMuted);
        await page.tap('#welcome [data-tap="RB"]');
        await expect.poll(() => game(page, G => G.sfxMuted)).toBe(!muted);
        // Everything down the middle, and nothing touching
        const boxes = await page.evaluate(() => [...document.querySelectorAll('#welcome h1 b, .character-select, .welcome-instructions > div, .tap-line')].map(e => { const r = e.getBoundingClientRect(); return { mid: r.left + r.width / 2, top: r.top, bottom: r.bottom, title: e.tagName === 'B' }; }));
        boxes.forEach((b, i) => {
            if (!b.title) expect(Math.abs(b.mid - 422)).toBeLessThan(3);
            if (i) expect(b.top - boxes[i - 1].bottom).toBeGreaterThan(6);
        });
        const picked = await game(page, G => G.selectedPlayerIndex);
        await page.tap('#welcome [data-tap="RIGHT"]');
        await expect.poll(() => game(page, G => G.selectedPlayerIndex)).not.toBe(picked);
        expect(await state(page)).toBe(0);
        if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
        await page.tap('#welcome [data-tap="SELECT"]');
        await expect(page.locator('#newGameModal')).toBeVisible();
        await page.tap('#newGameModal button:last-child');
        await expect(page.locator('#newGameModal')).toBeHidden();
        expect(await state(page)).toBe(0);
        await page.waitForTimeout(600); // (it ignores a tap straight after a change)
        await page.touchscreen.tap(60, 60); // anywhere else
        await expect.poll(() => state(page)).toBe(1);
    });

    test('an unlock says only what you got, and a tap anywhere goes on', async ({ page }) => {
        await inPlay(page);
        await page.evaluate(async () => {
            localStorage.clear();
            const { Globals } = await import('/assets/js/modules/Globals.js');
            Globals.isUnlocking = false;
            window.done = false;
            (await import('/assets/js/modules/Unlocks.js')).handleUnlocks(['game/audio/music', 'game/audio/soundeffects']).then(() => { window.done = true; });
        });
        const box = page.locator('#unlock-overlay');
        await expect(box).toBeVisible();
        await expect(box).not.toContainText(/Design|Cryptoskillz|Seed/);
        const first = await box.locator('h2').textContent();
        await page.waitForTimeout(450); // (a thumb still playing doesn't close it)
        await page.touchscreen.tap(60, 60);
        await expect(box.locator('h2')).not.toHaveText(first);
        expect(await page.evaluate(() => window.done)).toBe(false); // one tap, one unlock
        await page.waitForTimeout(450);
        await page.touchscreen.tap(780, 300);
        await expect(box).toBeHidden();
        expect(await page.evaluate(() => window.done)).toBe(true);
    });

    test('you and the enemies are drawn bigger, but not made bigger', async ({ page }) => {
        await inPlay(page);
        expect(await page.evaluate(async () => {
            const { Globals: G } = await import('/assets/js/modules/Globals.js');
            const { phoneSize } = await import('/assets/js/modules/Viewport.js');
            return { you: phoneSize(20) > 1.3, boss: phoneSize(70), size: G.player.size };
        })).toEqual({ you: true, boss: 1, size: 20 });
    });

    test('held upright it pauses and asks you to turn the phone', async ({ page }) => {
        await inPlay(page);
        await expect(page.locator('#turn-phone')).toBeHidden();
        await page.setViewportSize({ width: 390, height: 700 });
        await expect(page.locator('#turn-phone')).toBeVisible();
        await expect.poll(() => state(page)).toBe(3);
        await page.setViewportSize({ width: 844, height: 340 });
        await expect(page.locator('#turn-phone')).toBeHidden();
    });

    test('a key puts the touch controls away, and a touch brings them back', async ({ page }) => {
        await inPlay(page);
        await page.keyboard.press('KeyD');
        await expect(page.locator('body')).not.toHaveClass(/touch/);
        await expect(page.locator('#touch-ui')).toBeHidden();
        await page.touchscreen.tap(420, 200);
        await expect(page.locator('body')).toHaveClass(/touch/);
        await expect(page.locator('#touch-ui')).toBeVisible();
    });
});

test('with a mouse and keyboard there are no touch controls, and nothing is drawn bigger', async ({ page }) => {
    await openGame(page);
    expect(await page.evaluate(async () => (await import('/assets/js/modules/Viewport.js')).phoneSize(20))).toBe(1);
    await playLevel(page, 1);
    await expect(page.locator('body')).not.toHaveClass(/touch/);
    await expect(page.locator('#touch-ui')).toBeHidden();
    await expect(page.locator('#turn-phone')).toBeHidden();
});
