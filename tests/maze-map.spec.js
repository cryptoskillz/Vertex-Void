const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('maze: the Keeper takes the map back when the level is over', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 6);
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush()); // skip the level intro
    const had = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { mazeMap } = await import('/assets/js/modules/Maze.js');
        const { emit, EVENTS } = await import('/assets/js/modules/Events.js');
        Globals.wrongTurns = 5; // lost often enough to be given the map
        const had = mazeMap();
        emit(EVENTS.LEVEL_COMPLETE, { level: Globals.gameData.name });
        return { had, now: mazeMap() };
    });
    expect(had).toEqual({ had: true, now: false });
    await expect(page.locator('#narrator')).toContainText("i'll take that map back", { timeout: 5000 });
});
