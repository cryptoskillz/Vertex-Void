// Narrator.js - The Keeper (the voice that runs this place) and the player's short answers.
// Level JSON "narration": { "intro": [lines], "outro": [lines], "player": { "intro": line after the intro,
//   "onKill": after the first kill, "onPickup:gun": after picking up that type of item },
//   "boss": [talk] (plain strings are the Keeper's) the first time you walk into the boss room, "bossKilled": [talk] once it is dead }
// A player line can be a whole exchange instead of one line, so the Keeper answers back:
//   "onKill": [{ "you": "They talk a lot." }, { "keeper": "..." }]  (a plain string in the list is yours)
// A Keeper line with THWACK! or KWATZ! in it (his slap and his shout, before advice) lands hard: the screen jumps and it cracks.
// Lines for moments in any level are in json/narration/events.json: lists of { "keeper": line } and
// { "you": line }. "death" is a plain list that takes turns. "bonus:<kind>" lists are choices: the Keeper
// says one of them as he hands over a special reward (speedy, perfect, no damage, shooter, pacifist, key, ghost).
// "dejaVu": { "you": line, "keeper": [answers] }: your line, then one of his, picked at random.
// The Keeper types in the middle of the screen, above everything. You talk under your own shape.
import { hasGun } from './Armed.js';
import { Globals } from './Globals.js';
import { on, EVENTS } from './Events.js';
import { STATES } from './Constants.js';
import { Save, KEYS, getUnlockedIds } from './Storage.js';
import { giveMusic, mazeMap } from './Maze.js';
import { SFX } from './Audio.js';

let lines = {};           // events.json
let queue = [];
let current = null;
let timer = null;
let quietRooms = 0;       // new rooms in a row without a kill
let deaths = 0;
let askedGhostTime = false; // "how long has it been?", once a run, while you can't see the ghost timer
let lastBonusLine = 0;
let puzzleRooms = 0;      // puzzle rooms walked into this run (his complaints take turns)
let dejaVuSaid = false;   // the deja vu exchange, once a level
const DEJA_VU_CHANCE = 0.3;
const ESCAPE_TALK_CHANCE = 0.25;  // an ordinary escape gets a line now and then (always the first in a level)
const ARMING_MOCK_CHANCE = 0.33;  // picking up something for a gun you don't carry: he says so now and then
const escapeTalk = { heard: false, now: false, last: null, prev: null };
let armingMocked = false;         // once a level
const BONUS_LINE_GAP = 20000; // ms between his bonus lines, so a good run isn't all talk
const said = new Set();   // things said since the page loaded (or the game was last finished)

const saidEver = () => Save.json(KEYS.NARRATOR_SAID, []);

function element() {
    let el = document.getElementById('narrator');
    if (!el) {
        el = document.createElement('div');
        el.id = 'narrator';
        el.setAttribute('aria-live', 'polite');
        document.body.appendChild(el);
    }
    return el;
}

function next() {
    clearTimeout(timer);
    current = queue.shift() || null;
    const el = element();
    el.textContent = '';
    el.style.display = current?.keeper ? 'block' : 'none';
    if (!current) return;
    if (current.you) { timer = setTimeout(next, 1500 + current.you.length * 50); return; }

    const text = current.keeper, hold = 1300 + text.length * 25;
    thwack(el, text);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        el.textContent = text;
        timer = setTimeout(next, hold + text.length * 30);
        return;
    }
    const type = n => {
        el.textContent = text.slice(0, n);
        timer = n < text.length ? setTimeout(type, 35, n + 1) : setTimeout(next, hold);
    };
    type(1);
}

// THWACK! or KWATZ!: the Keeper's slap, or his shout, before a piece of advice
export const SLAP = /\b(THWACK|KWATZ)!/;
function thwack(el, text) {
    const hit = SLAP.test(text);
    el.classList.toggle('thwack', hit);
    if (!hit) return;
    void el.offsetWidth; // start the pop again
    SFX.thwack?.();
    if (Globals.screenShake) {
        Globals.screenShake.power = Math.max(Globals.screenShake.power || 0, 8);
        Globals.screenShake.endAt = Date.now() + 220;
    }
}

// Queue some lines: [{ keeper }, { you }]
export function say(list) {
    queue.push(...(list || []).filter(l => l.keeper || l.you));
    if (!current) next();
}

// Drop whatever is being said
// What's being said now, and what's waiting (for tests)
export const nowSaying = () => ({ current, queue: [...queue] });

export function hush() {
    queue = [];
    next();
}

function sayOnce(id, list = lines[id]) {
    if (!list || said.has(id)) return;
    said.add(id);
    say(list);
}

function sayOnceEver(id) {
    const ids = saidEver();
    if (!lines[id] || ids.includes(id)) return;
    Save.set(KEYS.NARRATOR_SAID, [...ids, id]);
    say(lines[id]);
}

const levelLines = () => Globals.gameData?.narration || {};
const levelId = part => `${part}:${Globals.gameData?.name || ''}`;
const keeper = list => (list || []).map(text => ({ keeper: text }));
// One line of yours, or a back and forth: strings in a list are yours
const talk = line => !line ? [] : Array.isArray(line)
    ? line.map(l => typeof l === 'string' ? { you: l } : l)
    : [typeof line === 'string' ? { you: line } : line];
const playerLine = key => {
    const line = levelLines().player?.[key];
    if (line) sayOnce(levelId(key), talk(line));
};
const levelTalk = key => {
    const list = levelLines()[key];
    if (list) sayOnce(levelId(key), [].concat(list).map(l => typeof l === 'string' ? { keeper: l } : l)); // strings here are the Keeper's
};

// The player's line, under their shape
export function drawPlayerLine() {
    if (!current?.you || Globals.gameState !== STATES.PLAY) return;
    const { ctx, player: p, canvas } = Globals;
    ctx.save();
    ctx.font = "bold 15px 'Courier New'";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const half = ctx.measureText(current.you).width / 2 + 8;
    const x = Math.max(half, Math.min(canvas.width - half, p.x));
    const below = p.y + p.size + 20, y = below > canvas.height - 12 ? p.y - p.size - 20 : below;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'black';
    ctx.strokeText(current.you, x, y);
    ctx.fillStyle = '#5dade2';
    ctx.fillText(current.you, x, y);
    ctx.restore();
}

const ROOM_LINES = ['trophy', 'home', 'matrix', 'shop', 'upgrade'];
const pickOne = list => list[Math.floor(Math.random() * list.length)];

// Leaving a room with its handouts still on the floor (Pip's peashooter and bomb): 'gun', 'bomb', 'both' or null
let pacifierFired = false, confettiSaid = false; // the THWACK for firing the pacifier comes once

function leftTools(room = Globals.roomData) {
    const special = Array.isArray(room?.item?.special) ? room.item.special : [];
    const offered = Globals.toolsLeft || []; // what he put down at the start of the run and you haven't taken
    if (!special.length && !offered.length) return null;
    const p = Globals.player;
    const from = loc => !!loc && special.some(s => s.endsWith(loc) || loc.endsWith(s)); // ("json/rewards/..." or "rewards/...")
    const here = (Globals.groundItems || []).filter(i => from(i.data?.location) && (i.roomX ?? p.roomX) === p.roomX && (i.roomY ?? p.roomY) === p.roomY);
    const gun = offered.includes('gun') || here.some(i => /\/guns\//.test(i.data.location)), bomb = offered.includes('bomb') || here.some(i => /\/bombs\//.test(i.data.location));
    return gun && bomb ? 'both' : gun ? 'gun' : bomb ? 'bomb' : null;
}

export async function setupNarrator() {
    on(EVENTS.RUN_STARTED, () => {
        quietRooms = 0;
        askedGhostTime = false;
        if (giveMusic()) say(lines.mazeMusic);
        sayOnce(levelId('intro'), [...keeper(levelLines().intro), ...talk(levelLines().player?.intro)]);
    });
    on(EVENTS.LEVEL_COMPLETE, () => {
        // The maze's map was only on loan: the Keeper takes it back on the way out
        const hadMap = mazeMap() === true;
        if (hadMap) Globals.wrongTurns = 0;
        const left = leftTools();
        if (said.has(levelId('outro')) && !hadMap && !left) return;
        hush(); // the way out cuts off anything still being said
        if (left && lines[`leftTools:${left}`]?.length) say([pickOne(lines[`leftTools:${left}`])]);
        Globals.toolsLeft = null; // (said once, at the end of the level they were put down in)
        if (hadMap) say(lines.mazeMapBack);
        sayOnce(levelId('outro'), keeper(levelLines().outro));
    });
    on(EVENTS.ENEMY_KILLED, () => {
        quietRooms = 0;
        sayOnceEver('firstKill');
        playerLine('onKill');
        if (Globals.killEnemyCount >= 100) sayOnceEver('hundredKills');
    });
    on(EVENTS.BOSS_KILLED, () => { quietRooms = 0; levelTalk('bossKilled'); });
    on(EVENTS.ITEM_PICKED_UP, ({ item }) => {
        playerLine(`onPickup:${item?.type}`);
        if (item?.offered && Globals.toolsLeft) Globals.toolsLeft = Globals.toolsLeft.filter(k => k !== item.offered);
        // Something for a gun, picked up with no gun to put it on (a pacifist run): now and then he mocks you
        if (item?.type === 'modifier' && item.modify === 'gun' && !hasGun() && !armingMocked && !current && lines.armingPacifist?.length && Math.random() < ARMING_MOCK_CHANCE) {
            armingMocked = true;
            say([pickOne(lines.armingPacifist)]);
        }
        if (/ghostt*rap/i.test(item?.location || '')) sayOnce('ghostTrap');
    });
    on(EVENTS.MAP_GIVEN, () => say(lines.mazeMap));
    on(EVENTS.TOOLS_OFFERED, () => { if (lines.toolsOffered?.length) say([pickOne(lines.toolsOffered)]); });
    // The pacifist run's prize, and the moment you find out what it does
    on(EVENTS.PACIFIER_GIVEN, () => { pacifierFired = confettiSaid = false; if (lines.pacifierGiven?.length) say([pickOne(lines.pacifierGiven)]); });
    on(EVENTS.CONFETTI, () => {
        if (confettiSaid || !lines.confetti?.length) return;
        confettiSaid = true;
        say([pickOne(lines.confetti)]);
    });
    on(EVENTS.PACIFIER_FIRED, () => {
        if (pacifierFired || !lines.pacifierFired?.length) return;
        pacifierFired = true;
        say([pickOne(lines.pacifierFired)]);
    });
    // Special rewards are his to give: one line, picked at random, now and then (not over another line)
    on(EVENTS.BONUS, ({ kind }) => {
        const pick = lines[`bonus:${kind}`], now = Date.now();
        if (!pick?.length || current || now - lastBonusLine < BONUS_LINE_GAP) return;
        lastBonusLine = now;
        say([pick[Math.floor(Math.random() * pick.length)]]);
    });
    // Stuck, and his gifts: something different each time in a level (lists of exchanges, taken in turn).
    // The last gift's line comes at once, with the bomb, not after whatever he was still saying.
    const nth = (list, n = 0) => Array.isArray(list?.[0]) ? list[n % list.length] : list;
    on(EVENTS.STUCK, ({ kind, n }) => say(nth(lines[`stuck:${kind}`], n)));
    on(EVENTS.GIFT, ({ kind, n, last }) => {
        if (last && lines['gift:last']) { hush(); say(nth(lines['gift:last'], n)); return; }
        say(nth(lines[`gift:${kind}`], n));
    });
    on(EVENTS.GHOST_NEAR, () => sayOnce('lingering'));
    on(EVENTS.GHOST_APPEARED, () => {
        sayOnceEver('firstGhost');
        // No ghost timer yet: the Keeper asks instead
        const hasTimer = Globals.gameData?.showGhostTimer || Globals.gameData?.showGhostimer || getUnlockedIds().includes('ghosttimer');
        if (!hasTimer && !askedGhostTime && lines.ghostTime) {
            askedGhostTime = true;
            say(lines.ghostTime);
        }
    });
    on(EVENTS.PLAYER_DIED, () => {
        if (!lines.death?.length) return;
        hush();
        say([{ keeper: lines.death[deaths++ % lines.death.length] }]);
    });
    on(EVENTS.ROOM_ENTERED, ({ room, firstVisit }) => {
        // (the upgrade room is a "shop" by type, but it has its own lines: nobody there to be civil)
        const type = room?.templateId === 'upgrade' || room?._type === 'upgrade' ? 'upgrade' : [room?._type, room?.type].find(t => ROOM_LINES.includes(t));
        if (type) sayOnce(type);
        if (room?._type === 'boss') levelTalk('boss');
        if (firstVisit && ++quietRooms >= 10) sayOnce('pacifistHint');
        // A puzzle room: he hates them (nothing dies). The claw machine and the mirror get their own line.
        if (room?.puzzle && firstVisit && !room._pz?.solved) {
            const P = room.puzzle;
            if (P.crane && !said.has('puzzle:crane')) sayOnce('puzzle:crane');
            else if (room.modifier === 'mirror' && !said.has('puzzle:mirror')) sayOnce('puzzle:mirror');
            else if (!current) say(nth(lines.puzzle, puzzleRooms));
            puzzleRooms++;
            if ((room.enemies || []).length) sayOnce('puzzle:speed');
        }
        // A funhouse: the Keeper says what's going on (the first one each run), and that it's over when it is
        if (room?.modifier === 'funhouse' && !room.cleared) { said.delete('funhouseBeaten'); sayOnce('funhouse'); }
    });
    // How the puzzle went: one line, picked at random (too slow always gets said; the rest wait for quiet)
    on(EVENTS.PUZZLE, ({ kind }) => {
        const pick = lines[`puzzle:${kind}`];
        if (kind === 'pacifist' && pick) { hush(); say(pick); return; } // a whole exchange, at once
        if (!pick?.length || (current && kind !== 'tooSlow')) return;
        say([pick[Math.floor(Math.random() * pick.length)]]);
    });
    // The lock switch's way out (Escape.js): one line, picked at random. How it ends always gets said.
    // Not every room, though: the start and the end of an ordinary escape are said the first time in a level,
    // then about one time in four, never two rooms running. A boss getting away is rare: that's always said.
    on(EVENTS.ESCAPE, ({ kind }) => {
        const pick = lines[`escape:${kind}`];
        if (!pick?.length || (current && (kind === 'start' || kind === 'offer'))) return;
        if (kind === 'start' || kind === 'done') {
            const room = `${Globals.player?.roomX},${Globals.player?.roomY}`;
            if (kind === 'start') escapeTalk.now = !escapeTalk.heard || (escapeTalk.last !== escapeTalk.prev && Math.random() < ESCAPE_TALK_CHANCE);
            if (kind === 'start') { escapeTalk.prev = escapeTalk.last; if (escapeTalk.now) escapeTalk.last = room; }
            if (!escapeTalk.now) return;
            escapeTalk.heard = true;
            if (kind === 'done') escapeTalk.now = false;
        }
        if (kind === 'returned' || kind === 'watching') { say([pick[Math.floor(Math.random() * pick.length)]]); return; } // (after his boss room lines)
        if (kind !== 'start') hush();
        say([pick[Math.floor(Math.random() * pick.length)]]);
    });
    // Deja vu (a wrong turn in the maze): now and then you're pleased about it, and the Keeper answers (Chris, 20 Dec).
    // About one time in three, once a level at most.
    on(EVENTS.DEJA_VU, () => {
        const x = lines.dejaVu;
        if (!x?.you || !x.keeper?.length || dejaVuSaid || current || Math.random() >= DEJA_VU_CHANCE) return;
        dejaVuSaid = true;
        say([{ you: x.you }, { keeper: x.keeper[Math.floor(Math.random() * x.keeper.length)] }]);
    });
    on(EVENTS.RUN_STARTED, () => { dejaVuSaid = false; armingMocked = false; Object.assign(escapeTalk, { heard: false, now: false, last: null, prev: null }); }); // (every level starts with one)
    on(EVENTS.ROOM_CLEARED, ({ room }) => {
        if (room?.modifier === 'funhouse') sayOnce('funhouseBeaten'); // each one: the controls are yours again
    });
    on(EVENTS.GAME_WON, () => said.clear());
    // A fresh run hears each level's lines again (a restart after dying doesn't: you get "not yet." instead)
    on(EVENTS.NEW_RUN, () => [...said].filter(id => id.includes(':') || id.startsWith('funhouse')).forEach(id => said.delete(id)));

    try {
        lines = await (await fetch('json/narration/events.json')).json();
    } catch (e) {
        console.warn('No narration events', e);
    }
}
