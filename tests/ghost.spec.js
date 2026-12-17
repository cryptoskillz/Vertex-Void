// The ghost: taunts when you try to leave, only follows into empty rooms, and bombs stay inside the closing walls
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

async function summonGhost(page) {
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const ghost = JSON.parse(JSON.stringify(Globals.enemyTemplates.ghost));
        Object.assign(ghost, { x: 600, y: 450, speed: 0, spawnTime: Date.now(), maxHp: ghost.hp });
        Globals.roomData.type = 'normal'; Globals.roomData._type = undefined; // not the start room: she won't stay there
        Globals.enemies = [ghost];
        Globals.ghostSpawned = true;
        Object.assign(Globals.player, { x: 100, y: 100 });
    });
}

test('R, N and P make the ghost laugh, even before pause is unlocked', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    await summonGhost(page);
    for (const [key, type] of [['r', 'ghost_restart'], ['n', 'ghost_newgame'], ['p', 'ghost_pause'], ['0', 'ghost_restart'], ['9', 'ghost_newgame']]) {
        await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            Globals.gameData.pause = false;
            Globals.enemies.find(e => e.type === 'ghost').lastTaunt = 0;
            Globals.floatingTexts = [{ type: 'normal', text: 'in the way', x: 0, y: 0, vy: 0, life: 1, decay: 0 }];
        });
        await page.keyboard.press(key, { delay: 60 });
        const r = await page.evaluate(async (type) => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const said = Globals.floatingTexts.find(t => t.type === 'speech')?.text;
            return { ok: Globals.speechData.types[type].includes(said), state: Globals.gameState, ghost: Globals.ghostSpawned };
        }, type);
        expect(r, key).toEqual({ ok: true, state: 1, ghost: true });
    }
});

test('the ghost follows into an empty room but not one with enemies', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const follow = (cleared) => page.evaluate(async (cleared) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const state = Globals.gameState;
        Globals.gameState = -1; // stop the game loop
        // A normal room with enemies in it, entered from its left
        const normal = c => {
            const d = Globals.levelMap[c].roomData;
            return !d.isBoss && !d.isSecret && !d.rush && (d.enemies || []).length > 0 && !['shop', 'start', 'trophy', 'home', 'matrix'].includes(d.type) && !['trophy', 'home', 'matrix'].includes(d._type);
        };
        const coord = Object.keys(Globals.levelMap).find(c => c !== '0,0' && normal(c));
        const [x, y] = coord.split(',').map(Number);
        Object.assign(Globals.levelMap[coord], { cleared, savedEnemies: null, haunted: false });
        Globals.player.roomX = x - 1; Globals.player.roomY = y;
        Globals.gameData.ghost = { spawn: true, roomGhostTimer: 20000, roomFollow: true };
        Globals.enemies = [{ ...JSON.parse(JSON.stringify(Globals.enemyTemplates.ghost)), x: 400, y: 300 }];
        Globals.ghostSpawned = true;
        R.changeRoom(1, 0);
        const r = { follows: !!Globals.ghostEntry, enemies: Globals.enemies.length > 0 };
        Globals.gameState = state;
        return r;
    }, cleared);
    expect(await follow(false)).toEqual({ follows: false, enemies: true });
    expect(await follow(true)).toEqual({ follows: true, enemies: false });
});

test('bombs stay inside the walls when the room shrinks, and still open the doors', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const B = await import('/assets/js/modules/Bombs.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        Globals.enemies = [];
        Globals.canvas.width = 800; Globals.canvas.height = 600;
        Object.assign(Globals.player, { x: 400, y: 300 });
        Globals.roomShrinkSize = 150;
        const bomb = o => ({ vx: 0, vy: 0, baseR: 15, maxR: 60, explodeAt: Infinity, explosionDuration: 300, ...o });
        const inside = b => b.x >= 185 && b.x <= 615 && b.y >= 185 && b.y <= 415;

        const kicked = bomb({ x: 250, y: 300, vx: -30 });
        const resting = bomb({ x: 700, y: 50 });
        Globals.bombs = [kicked, resting];
        let ok = true;
        for (let i = 0; i < 100; i++) { B.updateBombsPhysics(); ok = ok && Globals.bombs.every(inside); }

        // Beside the left door, where it stands now
        const doors = { left: { active: 1 }, right: { active: 1 } };
        Globals.bombs = [bomb({ x: 190, y: 300, openRedDoors: true, exploding: true, explosionStartAt: Date.now(), damage: 0 })];
        B.drawBombs(doors);
        return { ok, left: !!doors.left.forcedOpen, right: !!doors.right.forcedOpen };
    });
    expect(r).toEqual({ ok: true, left: true, right: false });
});

test('restarting opens the walls again', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const shrink = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        Globals.roomShrinkSize = 120;
        await Globals.restartGame();
        return Globals.roomShrinkSize;
    });
    expect(shrink).toBe(0);
});

test('enemies keep their variant when you leave the room and come back', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Enemies.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Globals.gameState = -1; // stop the game loop
        const [c, d] = (() => { // two rooms side by side
            for (const k of Object.keys(Globals.levelMap)) {
                const [x, y] = k.split(',').map(Number);
                if (Globals.levelMap[`${x + 1},${y}`]) return [k, [1, 0]];
                if (Globals.levelMap[`${x},${y + 1}`]) return [k, [0, 1]];
            }
        })();
        const [x, y] = c.split(',').map(Number);
        Object.assign(Globals.player, { roomX: x, roomY: y });
        Globals.roomData = Globals.levelMap[c].roomData;
        Globals.ghostSpawned = false;
        Globals.enemies = [];
        E.spawnGroup({ type: 'grunt', variant: 'mega', shape: 'star', x: 300, y: 300 }, 0);
        E.spawnGroup({ type: 'tank', variant: 'gunner', shape: 'square', x: 500, y: 300 }, 0);
        const look = () => Globals.enemies.filter(e => e.type !== 'ghost').map(e => [e.templateId, e.variant, e.shape, e.size, e.speed, e.damage, e.gun]);
        const before = look();
        R.changeRoom(...d);
        R.changeRoom(-d[0], -d[1]);
        return { before, after: look() };
    });
    expect(r.before).toHaveLength(2);
    expect(r.after).toEqual(r.before);
});
