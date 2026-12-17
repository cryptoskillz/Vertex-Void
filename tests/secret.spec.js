const { test, expect } = require('@playwright/test');
const { openGame, loadLevel, playLevel } = require('./helpers');

for (const level of [4, 5, 6]) {
    test(`Level ${level} hides a stash off the golden path, behind hidden doors`, async ({ page }) => {
        await openGame(page);
        await loadLevel(page, level);
        const r = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            const { generateLevel } = await import('/assets/js/modules/Level.js');
            const dirs = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };
            const opposite = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
            const out = { runs: 100, found: 0, onPath: 0, visible: 0, unreachable: 0, modified: 0 };
            for (let i = 0; i < out.runs; i++) {
                generateLevel(Globals.gameData.NoRooms);
                const map = Globals.levelMap;
                const at = Object.keys(map).filter(c => map[c].roomData.name === 'Hidden Stash');
                if (at.length !== 1) continue;
                out.found++;
                if (Globals.goldenPath.includes(at[0])) out.onPath++;
                if (map[at[0]].roomData.modifier) out.modified++;
                const [x, y] = at[0].split(',').map(Number);
                // The doors into it, from every room next to it
                const ways = Object.entries(dirs).map(([side, [dx, dy]]) => map[`${x + dx},${y + dy}`]?.roomData.doors?.[opposite[side]]).filter(d => d && d.active);
                if (ways.some(d => !d.hidden)) out.visible++;
                if (!ways.some(d => !d.unbombable)) out.unreachable++;
            }
            return out;
        });
        expect(r).toEqual({ runs: 100, found: 100, onPath: 0, visible: 0, unreachable: 0, modified: 0 });
    });
}

test('a bomb shows the hidden door, a key opens it, and the stash pays out', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        const B = await import('/assets/js/modules/Bombs.js');
        const wait = ms => new Promise(res => setTimeout(res, ms));
        const until = async (fn, ms = 6000) => { const t = Date.now(); while (!fn() && Date.now() - t < ms) await wait(20); return !!fn(); };
        const map = Globals.levelMap, p = Globals.player;
        const stash = Object.keys(map).find(c => map[c].roomData.name === 'Hidden Stash');
        const [x, y] = stash.split(',').map(Number);
        // Stand in a normal room next to it (the trophy room can be one too, but its door has no lock)
        const sides = { right: [-1, 0], left: [1, 0], bottom: [0, -1], top: [0, 1] };
        const [side, [dx, dy]] = Object.entries(sides).find(([s, [ax, ay]]) => { const d = map[`${x + ax},${y + ay}`]?.roomData.doors?.[s]; return d && d.active && d.locked === 1 && (map[`${x + ax},${y + ay}`].roomData._type || 'normal') === 'normal'; });
        const host = map[`${x + dx},${y + dy}`];
        host.cleared = host.roomData.cleared = true;
        host.roomData.obstacles = [];
        delete host.roomData.modifier; // (backwards controls would walk away from the door)
        p.invuln = true;
        p.roomX = x + dx * 2; p.roomY = y + dy * 2; // (any spot beside the host will do)
        R.changeRoom(-dx, -dy);
        const door = Globals.roomData.doors[side], W = Globals.canvas.width, H = Globals.canvas.height;
        const at = { right: [W - 40, door.y], left: [40, door.y], bottom: [door.x, H - 40], top: [door.x, 40] }[side];
        const out = { before: [door.hidden, door.locked] };
        // Drop a normal bomb by the wall
        Globals.bomb = await (await fetch('/json/rewards/items/bombs/normal.json')).json();
        const b = { x: at[0], y: at[1], explodeAt: Date.now(), maxTimer: 1, damage: 0, radius: 100, baseR: 15, maxR: 100, explosionDuration: 200, openSecretRooms: Globals.bomb.doors.openSecretRooms, openLockedDoors: Globals.bomb.doors.openLockedDoors, openRedDoors: false, vx: 0, vy: 0 };
        Globals.bombs.push(b);
        out.shown = await until(() => !door.hidden);
        out.locked = door.locked;
        // Use a key on it
        await wait(600);
        p.inventory.keys = 1;
        const stand = { right: [W - 25, door.y], left: [25, door.y], bottom: [door.x, H - 25], top: [door.x, 25] }[side];
        p.x = stand[0]; p.y = stand[1];
        Globals.keys['Space'] = true;
        out.opened = await until(() => !door.locked);
        out.keysLeft = p.inventory.keys;
        p.x = stand[0]; p.y = stand[1];
        const key = { right: 'KeyD', left: 'KeyA', bottom: 'KeyS', top: 'KeyW' }[side];
        Globals.roomStartTime = Date.now() - 1000;
        Globals.keys[key] = true;
        out.entered = await until(() => Globals.roomData.name === 'Hidden Stash');
        Globals.keys[key] = false;
        out.leavable = !R.isRoomLocked();
        out.paid = await until(() => Globals.groundItems.length >= 3);
        return out;
    });
    expect(r).toEqual({ before: [true, 1], shown: true, locked: 1, opened: true, keysLeft: 0, entered: true, leavable: true, paid: true });
    expect(errors).toEqual([]);
});
