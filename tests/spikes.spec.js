const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('metal spikes hurt without stopping the player, and bombs cannot break them', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await page.waitForTimeout(2300); // room freeze
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const O = await import('/assets/js/modules/Obstacles.js');
        const p = Globals.player;
        Globals.enemies = [];
        Globals.roomData.obstacles = [{ type: 'spike', x: 100, y: 450, w: 80, h: 80 }];
        const total = () => p.hp + (p.shield?.hp || 0);
        const ready = () => { p.invuln = false; p.invulnUntil = 0; p.nextSpikeHit = 0; };

        const broke = O.blastObstacles(140, 490, 100);
        const left = O.getObstacles().length;

        // Health: one hit, and the player stays where they are
        if (p.shield) { p.shield.active = false; p.shield.hp = 0; }
        p.hp = 3; ready(); p.x = 140; p.y = 490;
        O.updateObstacles(); O.updateObstacles();
        const hp = total(), at = [p.x, p.y];

        // Beside them is safe
        p.hp = 3; ready(); p.x = 80;
        O.updateObstacles();
        const beside = total();
        p.x = 140;

        // Shield: several frames on the spikes still cost one hit
        p.hp = 3; p.shield = { ...(p.shield || {}), active: true, hp: 3 }; ready();
        for (let i = 0; i < 5; i++) O.updateObstacles();
        const shielded = total();

        return {
            broke, left, hp, at, shielded,
            enemy: O.isBlocked(140, 490, 10, 'enemy'),
            shot: O.isBlocked(140, 490, 4, 'shot'),
            player: O.isBlocked(140, 490, 10, 'player'),
            beside: beside,
            preset: (l => l.length >= 3 && l.every(o => o.type === 'spike'))(O.LAYOUTS.spikes(800, 600, Math.random)),
        };
    });
    expect(r).toEqual({ broke: 0, left: 1, hp: 2, at: [140, 490], shielded: 5, beside: 3, enemy: true, shot: false, player: false, preset: true });
});
