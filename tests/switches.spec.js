// Upgrade switches: standing on one selects it, Space pays. And the "No House Key!" door message.
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

async function enterUpgradeRoom(page) {
    await openGame(page);
    await playLevel(page, 4);
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        const room = await (await fetch('/json/rooms/special/upgrade/room.json')).json();
        Globals.enemies = []; Globals.groundItems = []; Globals.chests = [];
        Globals.roomData = room;
        S.spawnSwitches(room);
        Object.assign(Globals.player.inventory, { redShards: 400, maxRedShards: 500 });
        Object.assign(Globals.player, { x: 300, y: 400 });
    });
}
const shards = page => page.evaluate(async () => (await import('/assets/js/modules/Globals.js')).Globals.player.inventory.redShards);
const stand = (page, x, y) => page.evaluate(async ([x, y]) => {
    Object.assign((await import('/assets/js/modules/Globals.js')).Globals.player, { x, y });
}, [x, y]);

test('an upgrade switch only takes shards when Space is pressed, and keeps taking while it is held', async ({ page }) => {
    await enterUpgradeRoom(page);

    // Standing on it costs nothing
    await stand(page, 50, 50);
    await page.waitForTimeout(700);
    expect(await shards(page)).toBe(400);

    // One tap, one payment
    await page.keyboard.press('Space', { delay: 60 });
    await page.waitForTimeout(600);
    expect(await shards(page)).toBe(395);

    // Holding keeps paying, until the shards run out
    await page.keyboard.down('Space');
    await expect.poll(() => shards(page)).toBeLessThanOrEqual(380);
    await page.keyboard.up('Space');
    const left = await shards(page);
    expect(left % 5).toBe(0);
    await page.waitForTimeout(500);
    expect(await shards(page)).toBe(left);

    // Walking onto a switch with Space already down costs nothing
    await stand(page, 300, 400);
    await page.keyboard.down('Space');
    await page.waitForTimeout(100);
    await stand(page, 200, 50);
    await page.waitForTimeout(500);
    await page.keyboard.up('Space');
    expect(await shards(page)).toBe(left);
});

test('an upgrade payment is never more than you have or more than is left to pay', async ({ page }) => {
    await enterUpgradeRoom(page);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        const s = Globals.switches[0], inv = Globals.player.inventory;
        Object.assign(Globals.player, { x: s.x, y: s.y });
        s.item = null;
        const press = (have, spent) => {
            inv.redShards = have; s.amountSpent = spent; s.cooldown = 0;
            Globals.spaceHeld = false; S.updateSwitches();
            Globals.spaceHeld = true; S.updateSwitches();
            return [inv.redShards, s.amountSpent];
        };
        const normal = press(100, 20);
        // Held: the next one comes 15 frames later
        let frames = 0;
        while (inv.redShards === 95 && frames < 100) { S.updateSwitches(); frames++; }
        return { normal, frames, held: inv.redShards, poor: press(3, 20), broke: press(0, 20), nearlyDone: press(100, s.defaultCost - 2) };
    });
    expect(r).toEqual({ normal: [95, 25], frames: 15, held: 90, poor: [0, 23], broke: [0, 20], nearlyDone: [98, 0] });
});

test('holding Space on an upgrade pays faster and more the longer it is held', async ({ page }) => {
    await enterUpgradeRoom(page);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const S = await import('/assets/js/modules/Switches.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        const s = Globals.switches[0], inv = Globals.player.inventory;
        Object.assign(Globals.player, { x: s.x, y: s.y });
        s.item = null; s.defaultCost = 100000;
        inv.redShards = 50000; s.amountSpent = 0; s.cooldown = 0;
        Globals.spaceHeld = false; S.updateSwitches();
        Globals.spaceHeld = true; S.updateSwitches();
        s.heldSince -= 4000; // held for 4 seconds
        s.cooldown = 0;
        const before = inv.redShards;
        S.updateSwitches();
        const paid = before - inv.redShards, every = s.cooldown;
        Globals.spaceHeld = false; S.updateSwitches();
        return { paid, every, start: S.holdSpeed(0), late: S.holdSpeed(60000), let_go: s.heldSince };
    });
    expect(r.start).toEqual({ payment: 5, every: 15 });
    expect(r.paid).toBe(20);
    expect(r.every).toBe(4);
    expect(r.late).toEqual({ payment: 100, every: 4 });
    expect(r.let_go).toBe(0);
});

test('the home door says No House Key, even while a ghost is talking', async ({ page }) => {
    await openGame(page);
    await playLevel(page, 4);
    const texts = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const E = await import('/assets/js/modules/Entities.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Globals.gameState = -1; // stop the game loop: step by hand
        Globals.enemies = [];
        Globals.roomStartTime = 0;
        Globals.roomData.doors = { top: { active: 1, locked: 2 } };
        Globals.player.inventory.houseKey = false;
        Object.assign(Globals.player, { x: Globals.canvas.width / 2, y: 20, lastMoveX: 1, lastMoveY: 0 });
        const speech = () => [{ type: 'speech', text: 'Why does he keep up here?', life: 1 }];
        const said = () => Globals.floatingTexts.filter(t => t.type !== 'speech').map(t => t.text);

        // Walking into the door
        Globals.floatingTexts = speech();
        Globals.keys = { KeyW: true };
        R.updateRoomTransitions(Globals.roomData.doors, false);
        const walk = said();

        // Pressing Space at the door, facing another way
        const { STATES } = await import('/assets/js/modules/Constants.js');
        Globals.gameState = STATES.PLAY;
        Globals.floatingTexts = speech();
        Globals.keys = { Space: true };
        E.updateUse();
        return { walk, space: said() };
    });
    expect(texts).toEqual({ walk: ['No House Key!'], space: ['No House Key!'] });
});

test('a bought upgrade spawns for you to pick up and works once you do; left on the floor it is yours anyway; a maxed switch says what you maxed', async ({ page }) => {
    await enterUpgradeRoom(page);
    const buy = (attr) => page.evaluate(async (attr) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const s = Globals.switches.find(s => s.modify?.attr === attr);
        s.amountSpent = s.defaultCost - 1;
        Object.assign(Globals.player, { x: s.x, y: s.y });
        return { x: s.x, y: s.y };
    }, attr);
    const look = (attr) => page.evaluate(async (attr) => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { perkLevel } = await import('/assets/js/modules/Perks.js');
        const S = await import('/assets/js/modules/Switches.js');
        const s = Globals.switches.find(s => s.modify?.attr === attr);
        const token = Globals.groundItems.find(i => i.data?.type === 'upgrade');
        return { level: perkLevel(attr), token: token ? { name: token.data.name, x: token.x, y: token.y } : null, label: s && S.switchLabel(s).label, red: Globals.player.inventory.redShards };
    }, attr);

    await buy('torch');
    await page.waitForTimeout(300);
    await page.keyboard.press('Space', { delay: 60 });
    await page.waitForTimeout(300);
    await expect.poll(async () => (await look('torch')).token?.name).toBe('Torch');
    let r = await look('torch');
    expect(r.level).toBe(0);                  // not until you pick it up
    expect(r.label).toBe('Torch MAXED');      // but it can't be bought twice
    const paid = r.red;
    // Walk over it
    await page.evaluate(async ([x, y]) => Object.assign((await import('/assets/js/modules/Globals.js')).Globals.player, { x, y }), [r.token.x, r.token.y]);
    await expect.poll(async () => (await look('torch')).level).toBe(1);
    r = await look('torch');
    expect(r.token).toBeNull();
    expect(r.red).toBe(paid);                 // paid once

    // Buy another and leave it there: it is yours as soon as you go
    await buy('unconfused');
    await page.waitForTimeout(300);
    await page.keyboard.press('Space', { delay: 60 });
    await expect.poll(async () => (await look('unconfused')).token?.name).toBe("Can't Be Confused");
    await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const R = await import('/assets/js/modules/Rooms.js');
        Object.assign(Globals.player, { x: 640, y: 360 });
        const [x, y] = Globals.goldenPath[1].split(',').map(Number);
        R.changeRoom(x - Globals.player.roomX, y - Globals.player.roomY);
    });
    r = await look('unconfused');
    expect(r.level).toBe(1);
    expect(r.token).toBeNull();
});

test('each level of an upgrade costs more and goes up a class, common to legendary, then stops rising', async ({ page }) => {
    await enterUpgradeRoom(page);
    const r = await page.evaluate(async () => {
        const { Globals } = await import('/assets/js/modules/Globals.js');
        const { saveUpgrades } = await import('/assets/js/modules/Persistence.js');
        const S = await import('/assets/js/modules/Switches.js');
        const magnet = Globals.switches.find(s => s.modify?.attr === 'magnet');
        const hp = Globals.switches.find(s => s.modify?.attr === 'maxHp');
        const out = [];
        for (let n = 0; n <= 6; n++) {
            saveUpgrades(Array.from({ length: n }, () => ({ type: 'player', attr: 'maxHp', value: 1 })));
            out.push([S.upgradeClass(hp).name, S.upgradeCost(hp)]);
        }
        saveUpgrades([{ type: 'perk', attr: 'magnet', value: 1 }]);
        const m = [S.upgradeClass(magnet).name, S.upgradeCost(magnet)];
        saveUpgrades([]);
        return { out, m };
    });
    expect(r.out).toEqual([
        ['COMMON', 1000], ['UNCOMMON', 2000], ['RARE', 4000], ['EPIC', 8000],
        ['LEGENDARY', 16000], ['LEGENDARY', 16000], ['LEGENDARY', 16000]
    ]);
    expect(r.m).toEqual(['UNCOMMON', 2000]);
});
