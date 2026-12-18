// The cracktro (index.html, cracktro.js): 60 frames a second on any screen, the Crystal cube, and the music
const { test, expect } = require('@playwright/test');

test('the cracktro runs at 60 steps a second even on a 120Hz screen, and the Crystal cube turns', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/index.html');
    await page.waitForFunction(() => typeof window.drawCredits === 'function');
    const r = await page.evaluate(() => {
        // Drive the loop by hand: 240 frames of a 120Hz screen is two seconds
        window.requestAnimationFrame = () => 0;
        window.showCredits();
        let ticks = 0;
        const update = window.updateCredits;
        window.updateCredits = () => { ticks++; update(); };
        const start = performance.now();
        for (let i = 1; i <= 240; i++) loop(start + i * 1000 / 120);
        const at120 = ticks;
        ticks = 0;
        for (let i = 1; i <= 120; i++) loop(start + 2000 + i * 1000 / 60);
        return { at120, at60: ticks };
    });
    expect(Math.abs(r.at120 - 120)).toBeLessThanOrEqual(2);
    expect(Math.abs(r.at60 - 120)).toBeLessThanOrEqual(2);
    // The cube: the Crystal cube, rigid with striped and pinwheel faces, its patterns moving
    const crystal = await page.evaluate(async () => {
        const ctx = window.gameCtx, c = window.gameCanvas;
        ctx.clearRect(0, 0, c.width, c.height);
        drawCrystalCube(ctx, c.width / 2, c.height / 2, 120);
        const a = ctx.getImageData(0, 0, c.width, c.height).data;
        updateCredits(); updateCredits(); updateCredits();
        ctx.clearRect(0, 0, c.width, c.height);
        drawCrystalCube(ctx, c.width / 2, c.height / 2, 120);
        const b = ctx.getImageData(0, 0, c.width, c.height).data;
        return { painted: a.filter((v, i) => i % 4 === 3 && v).length, moved: a.some((v, i) => v !== b[i]), jelly: typeof window.drawJellyCube };
    });
    expect(crystal.painted).toBeGreaterThan(10000);
    expect(crystal.moved).toBe(true);
    expect(crystal.jelly).toBe('undefined');
    expect(errors).toEqual([]);
});

test('a click before the music is due does not start it early', async ({ page }) => {
    await page.goto('/index.html');
    await page.waitForFunction(() => typeof window.showCredits === 'function');
    await page.mouse.click(10, 10); // press to start
    await page.mouse.click(20, 20); // and again, impatient
    // (the start press plays it silently for a moment, to unlock it, then stops it)
    await expect.poll(() => page.evaluate(() => ({ started: !!window.cracktroMusicStarted, paused: window.cracktroAudio?.paused, muted: window.cracktroAudio?.muted }))).toEqual({ started: false, paused: true, muted: false });
});

test('the music starts when its moment comes, after one press to begin', async ({ page }) => {
    await page.goto('/index.html');
    await page.waitForFunction(() => typeof window.showCredits === 'function');
    await page.mouse.click(10, 10);
    await page.waitForFunction(() => window.cracktroMusicStarted, null, { timeout: 20000 });
    await expect.poll(() => page.evaluate(() => [!window.cracktroAudio.paused, window.cracktroAudio.muted, window.cracktroAudio.volume > 0]), { timeout: 5000 }).toEqual([true, false, true]);
});
