// Deja vu in the maze: now and then you're pleased about it and the Keeper answers. About one time in three,
// once a level at most.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('a deja vu can set off your line and one of the Keeper\'s answers, once a level', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const r = await page.evaluate(async () => {
        const N = await import('/assets/js/modules/Narrator.js');
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        const lines = await (await fetch('/json/narration/events.json')).json();
        const real = Math.random;
        N.hush();
        Math.random = () => 0.9; // the 70%: nothing
        emit(EVENTS.DEJA_VU, { to: '1,0' });
        const quiet = !N.nowSaying().current;
        Math.random = () => 0.1; // the 30%
        emit(EVENTS.DEJA_VU, { to: '1,0' });
        const s = N.nowSaying();
        const said = [s.current, ...s.queue];
        N.hush();
        emit(EVENTS.DEJA_VU, { to: '1,0' }); // not twice in a level
        const again = !!N.nowSaying().current;
        emit(EVENTS.RUN_STARTED, { level: 2 }); N.hush();
        emit(EVENTS.DEJA_VU, { to: '1,0' }); // a new level: it can come up again
        const nextLevel = !!N.nowSaying().current?.you;
        Math.random = real;
        N.hush();
        const neverPurgatory = lines.dejaVu.keeper.every(l => !/purgatory/i.test(l)); // (the Keeper keeps that word for Level 10)
        return { quiet, you: said[0]?.you, answered: lines.dejaVu.keeper.includes(said[1]?.keeper), neverPurgatory, again, nextLevel };
    });
    expect(r).toEqual({ quiet: true, you: "Deja vu. I get to kill them all again. Is this supposed to be purgatory? This is fun.", answered: true, neverPurgatory: true, again: false, nextLevel: true });
});

test('a wrong turn in the maze is a deja vu', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 1);
    const fired = await page.evaluate(async () => {
        const M = await import('/assets/js/modules/Maze.js');
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        let n = 0; on(EVENTS.DEJA_VU, () => n++);
        M.wrongTurn('9,9');
        return n;
    });
    expect(fired).toBe(1);
});
