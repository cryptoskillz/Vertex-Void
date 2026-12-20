// Sound effects unlock at the end of Level 0, and the Keeper turns the music on for the maze
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

const audio = (page) => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    return {
        sfx: !!Globals.gameData.soundEffects && !Globals.sfxMuted,
        music: !!Globals.gameData.music && !Globals.musicMuted,
        playing: !Globals.introMusic.paused,
        track: Globals.introMusic.src.split('/').pop(),
        unlocked: JSON.parse(localStorage.getItem('game_unlocked_ids') || '[]').includes('music'),
    };
});
// Everything the Keeper says from now on
const listen = (page) => page.evaluate(() => {
    window.heard = '';
    new MutationObserver(() => { window.heard += document.getElementById('narrator')?.textContent + '\n'; })
        .observe(document.body, { childList: true, subtree: true, characterData: true });
});
const heard = (page) => page.evaluate(() => window.heard);
const LINE = 'too quiet. a song, then. songs lead somewhere too.';

test('leaving Level 0 unlocks sound effects, and they are still on after a reload', async ({ page }) => {
    const errors = await openGame(page);
    expect((await audio(page)).sfx).toBe(false);
    // (Level 0 loads twice on a first visit, and the second load can swallow the first try)
    await expect(async () => {
        await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const E = await import('/assets/js/modules/Entities.js');
            if (Globals.isInitializing || !Globals.roomData.unlocks || Globals.isUnlocking) return;
            Globals.portal.active = true;
            E.handleLevelComplete();
        });
        await expect(page.locator('#unlock-overlay h2')).toHaveText('Text', { timeout: 1000 });
    }).toPass({ timeout: 15000 });
    await page.locator('#unlock-ok-btn').click();
    await expect(page.locator('#unlock-overlay h2')).toHaveText('Sound Effects');
    expect((await audio(page)).sfx).toBe(true);
    await page.reload();
    await expect.poll(async () => (await audio(page)).sfx, { timeout: 10000 }).toBe(true);
    expect(errors).toEqual([]);
});

test('the Keeper turns locked music on in the maze, for the maze only: the next level is quiet again', async ({ page }) => {
    const errors = await openGame(page);
    await page.locator('#gameCanvas').click();
    await playLevel(page, 5);
    await page.waitForTimeout(1000);
    expect(await audio(page)).toMatchObject({ music: false, unlocked: false });
    await page.evaluate(async () => (await import('/assets/js/modules/Narrator.js')).hush()); // skip the earlier levels' talk
    await listen(page);
    await playLevel(page, 6);
    await expect.poll(() => audio(page)).toMatchObject({ music: true, playing: true, track: '74.mp3', unlocked: false });
    await expect.poll(() => heard(page), { timeout: 15000 }).toContain(LINE);
    // Out of the maze: no music, it was never unlocked
    await playLevel(page, 7);
    await expect.poll(() => audio(page)).toMatchObject({ music: false, unlocked: false });
    await expect.poll(async () => (await audio(page)).playing).toBe(false);
    expect(errors).toEqual([]);
});

test('muted music comes on once in the maze, and can be muted again', async ({ page }) => {
    await openGame(page);
    await page.locator('#gameCanvas').click();
    await page.evaluate(() => localStorage.setItem('game_unlocked_ids', JSON.stringify(['music'])));
    const mute = () => page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.musicMuted = true; });
    await mute();
    await playLevel(page, 6);
    await expect.poll(async () => (await audio(page)).music).toBe(true);
    await mute();
    await playLevel(page, 6);
    await page.waitForTimeout(1500);
    expect((await audio(page)).music).toBe(false);
});

test('music you had muted comes on in the maze and is muted again once you are out of it', async ({ page }) => {
    await openGame(page);
    await page.locator('#gameCanvas').click();
    await page.evaluate(() => { localStorage.setItem('game_unlocked_ids', JSON.stringify(['music'])); localStorage.setItem('music_muted', 'true'); });
    await page.evaluate(async () => { (await import('/assets/js/modules/Globals.js')).Globals.musicMuted = true; });
    await playLevel(page, 6);
    await expect.poll(async () => (await audio(page)).music).toBe(true);
    await playLevel(page, 7);
    await expect.poll(async () => (await audio(page)).music).toBe(false);
    expect((await audio(page)).unlocked).toBe(true);
});
