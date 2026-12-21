const { test, expect } = require('@playwright/test');
const { openGame, loadLevel } = require('./helpers');

test.describe('Level generation', () => {
    for (const level of [4, 5, 6, 7, 8, 10]) {
        test(`Level ${level}: the boss is always reachable without keys`, async ({ page }) => {
            await openGame(page);
            await loadLevel(page, level);
            const r = await page.evaluate(async (level) => {
                const { Globals } = await import('/assets/js/modules/Globals.js');
                const { generateLevel } = await import('/assets/js/modules/Level.js');
                const dirs = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
                let blocked = 0, shopOnPath = 0, shops = 0;
                const runs = 200;
                for (let i = 0; i < runs; i++) {
                    generateLevel(Globals.gameData.NoRooms);
                    const map = Globals.levelMap;
                    const shop = Object.keys(map).find(c => map[c].roomData.type === 'shop' || map[c].roomData._type === 'shop');
                    if (shop) shops++;
                    if (shop && Globals.goldenPath.includes(shop)) shopOnPath++;
                    const seen = new Set(['0,0']), queue = ['0,0'];
                    while (queue.length) {
                        const c = queue.shift();
                        const [x, y] = c.split(',').map(Number);
                        const doors = map[c].roomData.doors || {};
                        for (const k in dirs) {
                            const d = doors[k];
                            if (!d || !d.active || d.hidden || d.locked) continue;
                            const n = `${x + dirs[k][0]},${y + dirs[k][1]}`;
                            if (map[n] && !seen.has(n)) { seen.add(n); queue.push(n); }
                        }
                    }
                    if (!seen.has(Globals.bossCoord)) blocked++;
                }
                return { runs, blocked, shopOnPath, shops };
            }, level);
            expect(r.blocked).toBe(0);
            expect(r.shopOnPath).toBe(0);
            expect(r.shops).toBe(r.runs);
        });
    }
});

test.describe('Start room', () => {
    for (const level of [2, 3, 4]) {
        test(`Level ${level}: only the first room is the start room`, async ({ page }) => {
            await openGame(page);
            await loadLevel(page, level);
            const startLike = await page.evaluate(async () => {
                const { Globals } = await import('/assets/js/modules/Globals.js');
                return Object.entries(Globals.levelMap)
                    .filter(([, r]) => r.roomData.name === 'The Beginning' || r.roomData._type === 'start' ||
                        (r.roomData.inactivePortal && !['home', 'matrix', 'upgrade'].includes(r.roomData._type || r.roomData.type)))
                    .map(([c]) => c);
            });
            expect(startLike).toEqual(['0,0']);
        });
    }
});

test('the controls tutorial only shows in the first room', async ({ page }) => {
    await openGame(page);
    await loadLevel(page, 2);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { isStartRoom } = await import('/assets/js/modules/Level.js');
        return Object.entries(Globals.levelMap).map(([c, room]) => {
            const [x, y] = c.split(',').map(Number);
            return [c, isStartRoom(room.roomData, x, y)];
        }).filter(([, s]) => s).map(([c]) => c);
    });
    expect(r).toEqual(['0,0']);
});

test('a key-locked door is locked on both sides and leads to (or out of) the shop, never into an ordinary room', async ({ page }) => {
    await openGame(page);
    const bad = [];
    for (const level of [4, 7]) {
        await loadLevel(page, level);
        bad.push(...await page.evaluate(async () => {
            const { Globals: G } = await import('/assets/js/modules/Globals.js');
            const { generateLevel } = await import('/assets/js/modules/Level.js');
            const D = { top: [0, -1, 'bottom'], bottom: [0, 1, 'top'], left: [-1, 0, 'right'], right: [1, 0, 'left'] };
            const isShop = e => e?.roomData.type === 'shop' || e?.roomData._type === 'shop';
            const out = [];
            for (let i = 0; i < 30; i++) {
                G.setSeed(824213 + i); // (Chris's seed, and the next few)
                generateLevel(G.gameData.NoRooms);
                Object.entries(G.levelMap).forEach(([c, e]) => Object.entries(e.roomData.doors || {}).forEach(([dir, d]) => {
                    if (!d.active || d.locked !== 1 || d.hidden) return;
                    const [x, y] = c.split(',').map(Number), [dx, dy, opp] = D[dir], other = G.levelMap[`${x + dx},${y + dy}`];
                    const back = other?.roomData.doors?.[opp];
                    if (!(isShop(e) || isShop(other)) || back?.locked !== 1) out.push(`${c} ${dir}`);
                }));
            }
            return out;
        }));
    }
    expect(bad).toEqual([]);
});
