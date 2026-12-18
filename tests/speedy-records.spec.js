// The best speedy time belongs to the room as you played it, not to every room made from the same template
const { test, expect } = require('@playwright/test');
const { openGame, playLevel } = require('./helpers');

test('speedy records are kept per room: template, size, layout and twist', async ({ page }) => {
    const errors = await openGame(page);
    await playLevel(page, 5);
    const r = await page.evaluate(async () => {
        const R = await import('/assets/js/modules/Rewards.js');
        localStorage.removeItem('vv_speedy_records');
        const base = { templateId: 'json/rooms/normal/a/room.json', name: 'A', width: 800, height: 600 };
        const bigger = { ...base, width: 900, height: 700 };
        const dark = { ...base, modifier: 'dark' };
        const pillars = { ...base, layout: 'pillars' };
        const other = { ...base, templateId: 'json/rooms/normal/b/room.json' };
        const first = R.logSpeedyRecord(2640, base);
        const slower = R.logSpeedyRecord(3000, base);
        const faster = R.logSpeedyRecord(1500, base);
        return {
            first, slower, faster,
            best: R.speedyRecord(base),
            others: [bigger, dark, pillars, other].map(room => R.speedyRecord(room)),
            again: R.speedyRecord({ ...base }), // a later copy of the same room
            levelRooms: (await import('/assets/js/modules/Globals.js')).Globals.levelMap && Object.values((await import('/assets/js/modules/Globals.js')).Globals.levelMap)
                .filter(m => !m.roomData._type || m.roomData._type === 'normal').every(m => !!m.roomData.templateId),
        };
    });
    expect(r).toMatchObject({ first: true, slower: false, faster: true, best: 1500, again: 1500, levelRooms: true });
    expect(r.others).toEqual([undefined, undefined, undefined, undefined]);
    expect(errors).toEqual([]);
});
