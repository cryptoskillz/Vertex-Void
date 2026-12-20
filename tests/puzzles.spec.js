// Puzzle rooms (Puzzles.js): the doors stay shut until the puzzle is done, every kind of puzzle can be done,
// beating the room's enemies inside the speedy time skips the puzzle, and a solved puzzle stays solved.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

const ROOMS = ['switchback', 'crystal_order', 'crystal_rush', 'simon_says', 'dead_weight', 'heavy_lifting', 'conveyor_works', 'shooting_gallery', 'claw_machine', 'mirror_mirror', 'lights_out', 'demolition', 'powder_keg'];

// Put the player in a puzzle room (no enemies unless asked), with the room awake
async function enter(page, name, opts = {}) {
    await page.evaluate(async ({ name, opts }) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const room = await (await fetch(`/json/rooms/puzzle/${name}/room.json`)).json();
        room._type = 'puzzle';
        Object.assign(room, opts.room || {});
        Globals.roomData = room;
        Globals.canvas.width = room.width;
        Globals.canvas.height = room.height;
        Globals.enemies = [];
        Globals.bullets = [];
        Globals.groundItems = [];
        Globals.roomFreezeUntil = Date.now() - 1;
        Object.assign(Globals.player, { x: 640, y: 660, vx: 0, vy: 0, hp: 10, invulnUntil: Date.now() + 600000 });
        window.__frame = () => new Promise(r => setTimeout(r, 80));
        window.__at = async (x, y, wait = 1) => { Object.assign(Globals.player, { x, y }); for (let i = 0; i < wait; i++) await window.__frame(); };
    }, { name, opts });
    await page.waitForTimeout(150);
}

const state = page => page.evaluate(async () => {
    const { Globals } = await import('/assets/js/modules/Globals.js');
    const { isRoomLocked } = await import('/assets/js/modules/Rooms.js');
    return { solved: !!Globals.roomData._pz?.solved, skipped: !!Globals.roomData._pz?.skipped, locked: isRoomLocked(), cleared: !!Globals.roomData.cleared };
});

test('every puzzle room is well formed: doors reachable, parts inside the room and off the door lanes', async ({ page }) => {
    await openGame(page);
    const bad = await page.evaluate(async (names) => {
        const G = await import('/assets/js/modules/RoomGrid.js');
        const out = [];
        for (const n of names) {
            const room = await (await fetch(`/json/rooms/puzzle/${n}/room.json`)).json();
            if (!room.puzzle) out.push(n + ': no puzzle');
            if (!Array.isArray(room.enemies)) out.push(n + ': needs "enemies" (even empty) for the debug room loader');
            const P = room.puzzle;
            const solids = [...(P.blocks || []).map(b => ({ type: 'block', x: b.x - 25, y: b.y - 25, w: 50, h: 50 })),
                ...(P.crane ? [{ type: 'wall', x: P.crane.x, y: P.crane.y, w: P.crane.w, h: P.crane.h }] : [])];
            const withSolids = { ...room, obstacles: [...(room.obstacles || []), ...solids.map(s => ({ ...s, type: 'wall' }))] };
            const lost = G.unreachableDoors(withSolids);
            if (lost.length) out.push(n + ': cannot reach ' + lost.join(','));
            const points = [...(P.pads || []), ...(P.blocks || []), ...(P.sequence?.switches || []), ...(P.targets || []), ...(P.reset ? [P.reset] : []), ...(P.simon ? [P.simon] : []), ...(P.crane ? [P.crane.control] : [])];
            points.forEach(p => {
                if (p.x < 20 || p.y < 20 || p.x > room.width - 20 || p.y > room.height - 20) out.push(`${n}: ${p.x},${p.y} outside`);
                const lane = (Math.abs(p.x - 640) < 70 && (p.y < 110 || p.y > 610)) || (Math.abs(p.y - 360) < 70 && (p.x < 110 || p.x > 1170));
                if (lane) out.push(`${n}: ${p.x},${p.y} in a door lane`);
            });
        }
        const manifest = await (await fetch('/json/rooms/puzzle/manifest.json')).json();
        if (manifest.rooms.length !== names.length) out.push('manifest lists ' + manifest.rooms.length);
        return out;
    }, ROOMS);
    expect(bad).toEqual([]);
});

test('switches in order: the doors stay shut, a wrong one resets, the right order opens them and it stays solved', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'switchback', { room: { enemies: [] } });
    expect((await state(page)).locked).toBe(true);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const sw = Globals.roomData.puzzle.sequence.switches;
        const away = () => window.__at(640, 660);
        await window.__at(sw[0].x, sw[0].y); await away();
        await window.__at(sw[2].x, sw[2].y); await away(); // wrong: 3 before 2
        const afterWrong = Globals.roomData._pz.next;
        for (const s of sw) { await window.__at(s.x, s.y); await away(); }
        return { afterWrong };
    });
    expect(r.afterWrong).toBe(0);
    await page.waitForTimeout(200);
    expect(await state(page)).toMatchObject({ solved: true, locked: false, cleared: true });
    // Out and back in: still solved, doors open
    const again = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { isRoomLocked } = await import('/assets/js/modules/Rooms.js');
        const room = Globals.roomData;
        Globals.roomData = { width: 800, height: 600, enemies: [], doors: {} };
        await window.__frame();
        Globals.roomData = room;
        await window.__frame();
        return { solved: room._pz.solved, locked: isRoomLocked() };
    });
    expect(again).toEqual({ solved: true, locked: false });
});

test('shootable hidden crystals: a shot hits one, and the time limit resets them', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'crystal_order');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const P = Globals.roomData.puzzle;
        const shoot = async s => { Globals.bullets.push({ x: s.x, y: s.y, vx: 0, vy: 0, size: 5, ownerType: 'player', life: 100 }); await window.__frame(); };
        await shoot(P.sequence.switches[0]);
        const one = Globals.roomData._pz.next;
        P.sequence.timeLimit = 100;
        await window.__frame(); await window.__frame();
        const reset = Globals.roomData._pz.next;
        P.sequence.timeLimit = 0;
        for (const s of P.sequence.switches) await shoot(s);
        return { one, reset };
    });
    expect(r).toEqual({ one: 1, reset: 0 });
    expect((await state(page)).solved).toBe(true);
});

test('simon says: repeating each round of the tune solves it, a wrong pad replays the same tune', async ({ page }) => {
    test.setTimeout(60000);
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'simon_says', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const cfg = Globals.roomData.puzzle.simon, size = 70, gap = size / 2 + 10;
        const pads = [[-gap, -gap], [gap, -gap], [gap, gap], [-gap, gap]].map(([dx, dy]) => ({ x: cfg.x + dx, y: cfg.y + dy }));
        const sm = () => Globals.roomData._pz.simon;
        const waitInput = async () => { for (let i = 0; i < 200 && sm().phase !== 'input'; i++) await window.__frame(); };
        const step = async i => { await window.__at(pads[i].x, pads[i].y); await window.__at(cfg.x, cfg.y); };
        await waitInput();
        const tune = [...sm().tune];
        await step((tune[0] + 1) % 4); // wrong
        const replay = sm().phase;
        await waitInput();
        const same = JSON.stringify(sm().tune) === JSON.stringify(tune);
        for (let round = 0; round < cfg.rounds.length; round++) {
            await waitInput();
            for (const i of [...sm().tune]) await step(i);
        }
        return { replay, same, rounds: sm().round };
    });
    expect(r).toEqual({ replay: 'wait', same: true, rounds: 4 });
    expect((await state(page)).solved).toBe(true);
});

test('weight pads: blocks push, settle on pads, and every pad down at once solves it; reset puts blocks back', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'dead_weight');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        await window.__frame();
        const P = Globals.roomData.puzzle;
        const blocks = Globals.roomData.obstacles.filter(o => o.type === 'block');
        // Shove a block to a spot, a push at a time (horizontal then vertical)
        const shove = async (b, tx, ty) => {
            for (let i = 0; i < 400; i++) {
                const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
                if (Math.abs(cx - tx) < 1 && Math.abs(cy - ty) < 1) break;
                b.stickUntil = 0;
                if (Math.abs(cx - tx) >= 1) Pz.pushBlock(b, Math.sign(tx - cx) * Math.min(2, Math.abs(tx - cx) * 2), 0);
                else Pz.pushBlock(b, 0, Math.sign(ty - cy) * Math.min(2, Math.abs(ty - cy) * 2));
            }
        };
        const start = { x: blocks[0].x, y: blocks[0].y };
        await shove(blocks[0], P.pads[0].x, P.pads[0].y);
        const moved = blocks[0].x !== start.x;
        await window.__at(P.reset.x, P.reset.y);
        const reset = blocks[0].x === start.x && blocks[0].y === start.y;
        await window.__at(1100, 400);
        await shove(blocks[0], P.pads[0].x, P.pads[0].y);
        await shove(blocks[1], P.pads[1].x, P.pads[1].y);
        await window.__frame();
        const twoOfThree = Globals.roomData._pz.solved;
        await window.__at(P.pads[2].x, P.pads[2].y, 2);
        return { moved, reset, twoOfThree };
    });
    expect(r).toEqual({ moved: true, reset: true, twoOfThree: false });
    expect((await state(page)).solved).toBe(true);
});

test('a block pushed into a pit fills it, and heavy pads ignore the player', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'heavy_lifting');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        await window.__frame();
        const P = Globals.roomData.puzzle;
        await window.__at(P.pads[0].x, P.pads[0].y, 2);
        const youCount = Globals.roomData._pz.padWeight[0];
        await window.__at(640, 600);
        const [upper, lower] = Globals.roomData.obstacles.filter(o => o.type === 'block');
        for (let i = 0; i < 200 && !upper.destroyed; i++) Pz.pushBlock(upper, 0, -2);
        const pit = Globals.roomData.obstacles.find(o => o.type === 'pit');
        for (let i = 0; i < 400 && !lower.on; i++) Pz.pushBlock(lower, 0, -2);
        await window.__frame();
        return { youCount, filled: upper.destroyed && pit.destroyed, onPad: Globals.roomData._pz.padWeight[0] };
    });
    expect(r).toEqual({ youCount: null, filled: true, onPad: 'block' });
});

test('conveyors carry blocks onto pads and carry you along', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'conveyor_works');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        await window.__frame();
        const [b1, b2] = Globals.roomData.obstacles.filter(o => o.type === 'block');
        for (let i = 0; i < 130; i++) Pz.pushBlock(b1, 0, -2); // up onto the top belt
        for (let i = 0; i < 110; i++) Pz.pushBlock(b2, 0, 2);  // down onto the bottom belt
        await window.__at(600, 530);
        const x0 = Globals.player.x;
        for (let i = 0; i < 160 && !Globals.roomData._pz.solved; i++) await window.__frame();
        return { carried: Globals.player.x < x0 - 20, weights: Globals.roomData._pz.padWeight };
    });
    expect(r).toEqual({ carried: true, weights: ['block', 'block'] });
    expect((await state(page)).solved).toBe(true);
});

test('target practice: shots light targets, lit ones go out after keepLit, all lit at once solves it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'shooting_gallery', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const P = Globals.roomData.puzzle;
        const at = tg => { const m = tg.move; if (!m) return tg; const k = Math.sin((Date.now() / 1000) * (m.speed || 1) + (m.phase || 0)); return { x: tg.x + (m.dx || 0) * k, y: tg.y + (m.dy || 0) * k }; };
        const shoot = async tg => { const p = at(tg); Globals.bullets.push({ x: p.x, y: p.y, vx: 0, vy: 0, size: 5, ownerType: 'player', life: 100 }); await new Promise(r => setTimeout(r, 20)); };
        P.keepLit = 150;
        await shoot(P.targets[0]);
        const lit = !!Globals.roomData._pz.lit[0];
        await window.__frame(); await window.__frame(); await window.__frame();
        const out = !Globals.roomData._pz.lit[0];
        P.keepLit = 6000;
        for (let pass = 0; pass < 3 && !Globals.roomData._pz.solved; pass++) for (const tg of P.targets) await shoot(tg);
        await window.__frame();
        return { lit, out };
    });
    expect(r).toEqual({ lit: true, out: true });
    expect((await state(page)).solved).toBe(true);
});

test('the claw machine: stand on the pad, steer, Space drops, the gold ball in the chute solves it', async ({ page }) => {
    test.setTimeout(60000);
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'claw_machine');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        const c = Globals.roomData.puzzle.crane;
        await window.__frame();
        await window.__at(c.control.x, c.control.y, 2);
        const cr = Globals.roomData._pz.crane;
        const driving = cr.driving && Pz.onControls();
        // Walking doesn't move you while you drive (the claw moves instead)
        const before = { ...cr };
        Globals.keys.KeyD = true;
        await window.__frame();
        Globals.keys.KeyD = false;
        const steered = cr.x > before.x && Math.abs(Globals.player.x - c.control.x) < 1;
        const gold = cr.prizes.find(q => q.gold);
        cr.x = gold.x; cr.y = gold.y;
        Globals.keys.Space = true;
        for (let i = 0; i < 200 && !Globals.roomData._pz.solved; i++) await window.__frame();
        return { driving, steered, free: !Pz.onControls() };
    });
    expect(r).toEqual({ driving: true, steered: true, free: true });
    expect((await state(page)).solved).toBe(true);
});

test('mirror pad: only your reflection presses it', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'mirror_mirror', { room: { _type: 'puzzle' } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        await window.__frame();
        const [m, pad] = Globals.roomData.puzzle.pads;
        const [b] = Globals.roomData.obstacles.filter(o => o.type === 'block');
        for (let i = 0; i < 300 && !b.on; i++) Pz.pushBlock(b, 0, 2);
        await window.__frame();
        const blockOn = Globals.roomData._pz.padWeight[1];
        await window.__at(Globals.canvas.width - m.x, Globals.canvas.height - m.y, 3);
        return { blockOn };
    });
    expect(r.blockOn).toBe('block');
    expect((await state(page)).solved).toBe(true);
});

test('lights out: it starts unsolved and stepping on the right tiles lights them all', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'lights_out', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        await window.__frame();
        const cfg = Globals.roomData.puzzle.tiles, st = Globals.roomData._pz.tiles;
        const cols = cfg.cols, rows = cfg.rows, n = cols * rows;
        const startedDark = st.on.some(v => !v);
        // Which tiles to step on: try every set
        const flip = (on, i) => { const c = i % cols, r = Math.floor(i / cols); [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dc, dr]) => { const nc = c + dc, nr = r + dr; if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) on[nr * cols + nc] = !on[nr * cols + nc]; }); };
        let plan = null;
        for (let mask = 0; mask < (1 << n) && !plan; mask++) {
            const on = [...st.on];
            for (let i = 0; i < n; i++) if (mask & (1 << i)) flip(on, i);
            if (on.every(Boolean)) plan = [...Array(n).keys()].filter(i => mask & (1 << i));
        }
        const size = cfg.size, gap = cfg.gap;
        for (const i of plan) {
            const x = cfg.x + (i % cols) * (size + gap) + size / 2, y = cfg.y + Math.floor(i / cols) * (size + gap) + size / 2;
            await window.__at(x, y);
            await window.__at(cfg.x - 40, cfg.y - 40); // off the grid between steps
        }
        return { startedDark, plan: !!plan };
    });
    expect(r).toEqual({ startedDark: true, plan: true });
    expect((await state(page)).solved).toBe(true);
});

test('speed skip: kill the enemies inside the speedy time and the puzzle is skipped; too slow and it stays', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    for (const fast of [true, false]) {
        await enter(page, 'switchback', { room: { speedGoal: fast ? 60000 : 50 } });
        const r = await page.evaluate(async () => {
            const { Globals } = await import('/assets/js/modules/Globals.js');
            Globals.enemies = [{ type: 'grunt', hp: 5, x: -999, y: -999, isDead: false, frozen: true }];
            await window.__frame(); await window.__frame();
            Globals.enemies[0].isDead = true;
            await window.__frame(); await window.__frame();
            return { solved: Globals.roomData._pz.solved, skipped: !!Globals.roomData._pz.skipped, tooSlow: !!Globals.roomData._pz.tooSlow };
        });
        expect(r).toEqual(fast ? { solved: true, skipped: true, tooSlow: false } : { solved: false, skipped: false, tooSlow: true });
    }
});

test('the ghost waits while a puzzle is being done, and puzzle rooms get no lock switch', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'claw_machine');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        Globals.player.roomX = 3; Globals.player.roomY = 3;
        Globals.ghostSpawned = false;
        Globals.roomStartTime = Date.now() - 999999;
        await window.__frame(); await window.__frame();
        S.spawnSwitches({ ...Globals.roomData, enemies: [{ type: 'grunt' }] });
        return { ghost: Globals.ghostSpawned, locks: Globals.switches.filter(s => s.action === 'lock').length };
    });
    expect(r).toEqual({ ghost: false, locks: 0 });
});

test('levels swap some ordinary rooms for puzzle rooms (never the start), each a different one', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const L = await import('/assets/js/modules/Level.js');
        Globals.gameData.puzzleRooms.chance = 1;
        Globals.gameData.puzzleRooms.max = 2;
        const found = [];
        for (let i = 0; i < 5; i++) {
            Globals.levelMap = {};
            L.generateLevel(Globals.gameData.NoRooms);
            const pz = Object.entries(Globals.levelMap).filter(([, e]) => e.roomData.puzzle);
            found.push({ n: pz.length, start: pz.some(([c]) => c === '0,0'), names: new Set(pz.map(([, e]) => e.roomData.name)).size, modifier: pz.some(([, e]) => e.roomData.modifier && e.roomData.modifier !== 'mirror') });
        }
        return found;
    });
    r.forEach(f => expect(f).toEqual({ n: 2, start: false, names: 2, modifier: false }));
});

test('bomb switches: only a blast sets them off, one bombed through to pays out an item, out of bombs drops one', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'demolition', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        await window.__frame();
        const cfg = Globals.roomData.puzzle.bombSwitches;
        cfg.itemChance = 1;
        const [open, hidden, walled] = cfg.switches;
        await window.__at(open.x, open.y, 2);
        const stepped = Globals.roomData._pz.bombed[0];
        Globals.player.inventory.bombs = 0;
        Globals.bombs = [];
        Globals.roomData._pz.bombGiftAt = 0;
        Globals.roomFreezeUntil = Date.now() - 5000;
        await window.__at(640, 600, 2);
        const gift = Globals.groundItems.some(it => /addbomb/.test(it.data?.location || ''));
        Globals.groundItems = [];
        Pz.blastPuzzle(open.x + 60, open.y, 100);
        const items0 = Globals.groundItems.length;
        Pz.blastPuzzle(hidden.x, hidden.y + 90, 100); // from outside the crates
        const prize = Globals.groundItems.length - items0;
        Pz.blastPuzzle(walled.x - 90, walled.y, 100);
        await window.__frame();
        return { stepped, gift, items0, prize };
    });
    expect(r).toEqual({ stepped: false, gift: true, items0: 0, prize: 1 });
    expect((await state(page)).solved).toBe(true);
});

test('debug: Ctrl+K solves the puzzle, and the Puzzles page can make every level get its most puzzle rooms', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'lights_out', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const D = await import('/assets/js/modules/Debug.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        const L = await import('/assets/js/modules/Level.js');
        await window.__frame();
        await D.runDebugAction('kill');
        const solved = Globals.roomData._pz.solved;
        const pages = D.DEBUG_PAGES.map(p => p.value);
        Pz.forcePuzzles(true);
        Globals.gameData.puzzleRooms.chance = 0;
        const counts = [];
        for (let i = 0; i < 4; i++) { Globals.levelMap = {}; L.generateLevel(Globals.gameData.NoRooms); counts.push(Object.values(Globals.levelMap).filter(e => e.roomData.puzzle).length); }
        Pz.forcePuzzles(false);
        return { solved, hasPage: pages.includes('puzzle'), counts };
    });
    expect(r.solved).toBe(true);
    expect(r.hasPage).toBe(true);
    r.counts.forEach(n => expect(n).toBe(3));
});

test('conveyors carry enemies and bombs too, and you as soon as you are half on one', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'conveyor_works', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        await window.__frame();
        const belt = Globals.roomData.puzzle.conveyors[1]; // runs left, y 500-560
        const en = { type: 'grunt', hp: 50, maxHp: 50, x: 700, y: 530, size: 15, speed: 0, damage: 0, frozen: true, freezeEnd: Date.now() + 60000 };
        Globals.enemies = [en];
        const bomb = { x: 800, y: 530, baseR: 15, exploding: false, vx: 0, vy: 0, timer: 99999, explodeAt: Date.now() + 99999 };
        Globals.bombs.push(bomb);
        Object.assign(Globals.player, { x: 900, y: belt.y - 5 }); // centre just off the belt, half on it
        const before = { en: en.x, bomb: bomb.x, you: Globals.player.x };
        await window.__frame(); await window.__frame(); await window.__frame();
        Globals.bombs = [];
        return { en: en.x < before.en - 5, bomb: bomb.x < before.bomb - 5, you: Globals.player.x < before.you - 5 };
    });
    expect(r).toEqual({ en: true, bomb: true, you: true });
});

test('shooting gallery with no gun: the Keeper calls it a pacifist run and the doors open', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'shooting_gallery', { room: { enemies: [] } });
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { on, EVENTS } = await import('/assets/js/modules/Events.js');
        const kinds = [];
        on(EVENTS.PUZZLE, ({ kind }) => kinds.push(kind));
        Globals.gun = { Bullet: { NoBullets: true } };
        for (let i = 0; i < 70 && !Globals.roomData._pz?.solved; i++) await window.__frame();
        return { kinds };
    });
    expect(r.kinds).toEqual(['pacifist']);
    expect((await state(page)).solved).toBe(true);
});

test('the puzzle timer (an unlock) counts up in a puzzle, down in a timed one, and stops when it is solved', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 5);
    await enter(page, 'crystal_rush');
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const Pz = await import('/assets/js/modules/Puzzles.js');
        Globals.gameData.showPuzzleTimer = true;
        await window.__frame();
        const sw = Globals.roomData.puzzle.sequence.switches;
        const waiting = Pz.puzzleClock();
        Globals.bullets.push({ x: sw[0].x, y: sw[0].y, vx: 0, vy: 0, size: 5, ownerType: 'player', life: 100 });
        await window.__frame(); await window.__frame();
        const running = Pz.puzzleClock();
        const el = document.getElementById('puzzle-timer');
        const shown = !el.classList.contains('hud-off');
        Pz.solvePuzzle();
        const a = Pz.puzzleClock().ms;
        await window.__frame(); await window.__frame();
        return { waiting: waiting.down && waiting.ms === 15000, running: running.down && running.ms < 15000, shown, stopped: Pz.puzzleClock().done && Pz.puzzleClock().ms === a };
    });
    expect(r).toEqual({ waiting: true, running: true, shown: true, stopped: true });
});
