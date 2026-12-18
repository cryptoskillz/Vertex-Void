// The cracktro (index.html, cracktro.js): 60 frames a second on any screen, a jelly cube, and the music
const { test, expect } = require('@playwright/test');

test('the cracktro runs at 60 steps a second even on a 120Hz screen, and the jelly cube bends', async ({ page }) => {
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
    // The cube: many small tiles, and its outline moves from one moment to the next
    const shape = await page.evaluate(() => {
        const ctx = window.gameCtx, c = window.gameCanvas;
        let fills = 0;
        const fill = ctx.fill.bind(ctx);
        ctx.fill = (...a) => { fills++; return fill(...a); };
        const shot = () => { ctx.clearRect(0, 0, c.width, c.height); drawJellyCube(ctx, c.width / 2, c.height / 2, 120); return ctx.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v).length; };
        const a = shot(); const tiles = fills;
        updateCredits(); updateCredits(); updateCredits(); updateCredits(); updateCredits(); updateCredits();
        const b = shot();
        ctx.fill = fill;
        return { tiles, a, b };
    });
    expect(shape.tiles).toBeGreaterThan(50);
    // The other look: the Crystal cube, rigid with striped and pinwheel faces
    const crystal = await page.evaluate(async () => {
        const ctx = window.gameCtx, c = window.gameCanvas;
        ctx.clearRect(0, 0, c.width, c.height);
        drawCrystalCube(ctx, c.width / 2, c.height / 2, 120);
        const config = await (await fetch('/json/cracktro.json')).json();
        return { painted: ctx.getImageData(0, 0, c.width, c.height).data.filter((v, i) => i % 4 === 3 && v).length, cube: config.cube };
    });
    expect(crystal.painted).toBeGreaterThan(10000);
    expect(['jelly', 'crystal', 'both']).toContain(crystal.cube);
    expect(shape.a).not.toBe(shape.b);
    expect(errors).toEqual([]);
});

test('a click before the music is due does not start it early', async ({ page }) => {
    await page.goto('/index.html');
    await page.waitForFunction(() => typeof window.showCredits === 'function');
    await page.mouse.click(10, 10); // press to start
    await page.mouse.click(20, 20); // and again, impatient
    const r = await page.evaluate(() => ({ started: !!window.cracktroMusicStarted, paused: window.cracktroAudio?.paused }));
    expect(r).toEqual({ started: false, paused: true });
});
