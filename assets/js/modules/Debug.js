import { applyDebugVisibility, doorOutlinesOn, toggleDoorOutlines, debugAllowed, debugVisible, toggleDebug } from './HUD.js';
import { Globals } from './Globals.js';
import { JSON_PATHS, DEBUG_FLAGS } from './Constants.js';
import { SFX, introMusic, fadeIn, fadeOut } from './Audio.js'; // Assuming SFX is exported
import { log } from './Utils.js';
import { updateUI } from './UI.js';
import { saveLoadout, Save, KEYS, wipeEverything } from './Persistence.js';
import * as Puzzles from './Puzzles.js';

// The pages of the debug menu, each with its Ctrl+number shortcut (DEBUG_KEYS below has the rest)
export const DEBUG_PAGES = [
    { value: 'main', label: 'Tools' },
    { value: 'player', label: 'Player' },
    { value: 'room', label: 'Room' },
    { value: 'spawn', label: 'Items' },
    { value: 'spawnEnemy', label: 'Enemies' },
    { value: 'spawnRoom', label: 'Go to Room' },
    { value: 'level', label: 'Go to Level' },
    { value: 'twist', label: 'Room Twist' },
    { value: 'puzzle', label: 'Puzzles' },
];
const PAGE_KEY = 'vv_debug_page';
let page = null;
export const debugPage = () => (page ??= DEBUG_PAGES.some(p => p.value === Save.str(PAGE_KEY)) ? Save.str(PAGE_KEY) : 'main');

export function showDebugPage(value, { focus = false } = {}) {
    page = value;
    Save.set(PAGE_KEY, value);
    document.querySelectorAll('#debug-tabs button').forEach(b => b.classList.toggle('on', b.dataset.page === value));
    renderDebugForm();
    // From the keyboard: straight into the search box, if the page has one (Esc gives the keys back to the game)
    if (focus) document.getElementById('debug-search')?.focus();
}

export function updateDebugEditor() {
    const tabs = document.getElementById('debug-tabs');
    if (!tabs || tabs.children.length) return;
    DEBUG_PAGES.forEach((p, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.page = p.value;
        b.innerHTML = `${p.label}<kbd>${MOD}${i + 1}</kbd>`;
        b.title = `${p.label} (Ctrl+${i + 1})`;
        b.onclick = () => { b.blur(); showDebugPage(p.value); Globals.canvas?.focus(); };
        tabs.appendChild(b);
    });
    showDebugPage(debugPage());
}

export function renderDebugForm() {
    // const debugForm = Globals.elements.debugForm;
    const debugForm = document.getElementById('debug-form');
    // const debugSelect = Globals.elements.debugSelect;
    if (!debugForm) return;
    debugForm.innerHTML = '';

    const type = debugPage();

    // (the look is in style.css: #debug-form input, select, button)
    function createInputStyle(el) {
        el.classList.add('debug-input');
    }

    // MAIN PAGE (Tools): switches, then things to do. Each shows its key, and DEBUG_KEYS does the same.
    if (type === 'main') {
        const section = (title) => {
            const h = document.createElement('div');
            h.className = 'debug-section';
            h.innerText = title;
            debugForm.appendChild(h);
        };
        const row = (label, keyHint, onClick, state) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'debug-row' + (state === undefined ? '' : state ? ' is-on' : ' is-off');
            // (the words read "GOD MODE (ON)": the pill is the (ON) part)
            btn.innerHTML = `<span class="debug-row-label">${label}${state === undefined ? '' : ` <b>(${state ? 'ON' : 'OFF'})</b>`}</span>${keyHint ? `<kbd>${keyHint}</kbd>` : ''}`;
            btn.onclick = () => { btn.blur(); onClick(); Globals.canvas?.focus(); };
            debugForm.appendChild(btn);
        };
        const key = id => DEBUG_KEYS.find(k => k.id === id)?.hint || '';

        section('Switches');
        row('GOD MODE', key('god'), () => runDebugAction('god'), !!DEBUG_FLAGS.GODMODE);
        row('MUSIC', '7', () => runDebugAction('music'), !!Globals.gameData.music);
        row('SOUND EFFECTS', '8', () => runDebugAction('sfx'), !!Globals.gameData.soundEffects);
        row('ON-SCREEN LOG', key('log'), () => runDebugAction('log'), !!Globals.gameData.debug?.log);
        row('SHOW DOOR OUTLINES', key('doors'), () => runDebugAction('doors'), doorOutlinesOn());

        section('This room');
        row('CLEAR THE ROOM', key('kill'), () => runDebugAction('kill'));
        row('HEAL TO FULL', key('heal'), () => runDebugAction('heal'));
        row(`EDIT THIS ROOM (${Globals.roomData?.templateId || Globals.roomData?.name || 'room'})`, key('edit'), () => runDebugAction('edit'));

        section('Go and get');
        row('SPAWN LOADOUT (Shotgun/Keys/Bombs/Gold)', key('loadout'), () => runDebugAction('loadout'));
        row('LOAD MATRIX ROOM', '', () => {
            const path = "json/rooms/secret/matrix/room.json";
            log("Debug Loading Matrix Room:", path);
            if (Globals.gameData) Globals.gameData.startRoom = null;
            if (window.DEBUG_FLAGS) window.DEBUG_FLAGS.TEST_ROOM = true;
            if (Globals.loadRoom) Globals.loadRoom(true, path, true);
        });
        row('NEW GAME (RESET & RELOAD)', '', () => {
            if (confirm("Reset game data and reload?")) {
                wipeEverything();
                location.reload();
            }
        });

        section('Keys');
        const help = document.createElement('div');
        help.className = 'debug-keys';
        help.innerHTML = [
            ['`', 'show or hide this menu'],
            [`${MOD}1-8`, 'open a page'],
            [key('find'), 'search the list'],
            ['Esc', 'back to the game'],
            ['↑↓ ⏎', 'pick from a list'],
            ['^ +', 'the keys beside each tool (Ctrl, not Cmd)'],
        ].map(([k, what]) => `<kbd>${k}</kbd><span>${what}</span>`).join('');
        debugForm.appendChild(help);
        return;
    }

    // SPAWN LOGIC
    if (type === 'spawn') {
        // Assume allItemTemplates is global or in Globals. 
        // Logic.js used window.allItemTemplates. We should encourage Globals.itemTemplates.
        // For now, fallback to window if Globals missing.
        // (Before the items load, this is Globals.itemTemplates, an empty object: a list either way, or the
        // debug window stopped the game starting)
        const raw = window.allItemTemplates || Globals.itemTemplates;
        const items = Array.isArray(raw) ? raw : Object.values(raw || {});

        if (!items.length) {
            debugForm.innerText = "No items loaded.";
            setTimeout(() => { if (page === 'spawn') renderDebugForm(); }, 500); // (they're on their way)
            return;
        }

        const container = document.createElement('div');
        container.style.padding = "10px";

        const searchInput = document.createElement('input');
        searchInput.placeholder = "Search items...";
        createInputStyle(searchInput);

        const select = document.createElement('select');
        createInputStyle(select);
        select.size = 10;

        function populate(filter = "") {
            select.innerHTML = "";
            items.forEach((item, idx) => {
                if (!item) return;
                const name = item.name || item.id || "Unknown";
                if (filter && !name.toLowerCase().includes(filter.toLowerCase())) return;

                const opt = document.createElement('option');
                opt.value = idx;
                const rarity = item.rarity ? `[${item.rarity.toUpperCase()}] ` : "";
                opt.innerText = `${rarity}${name} (${item.type})`;
                select.appendChild(opt);
            });
        }
        populate();

        searchInput.addEventListener('input', (e) => populate(e.target.value));

        const spawnBtn = document.createElement('button');
        spawnBtn.innerText = "SPAWN";
        createInputStyle(spawnBtn);
        spawnBtn.style.background = "#27ae60";
        spawnBtn.style.cursor = "pointer";
        spawnBtn.onclick = () => {
            spawnBtn.blur();
            const idx = select.value;
            if (idx === "") return;
            const itemTemplate = items[idx];
            log("Debug Spawn Template:", itemTemplate);

            Globals.groundItems.push({
                x: Globals.player.x + (Math.random() * 60 - 30),
                y: Globals.player.y + (Math.random() * 60 - 30),
                data: JSON.parse(JSON.stringify(itemTemplate)),
                roomX: Globals.player.roomX,
                roomY: Globals.player.roomY,
                vx: 0, vy: 0,
                solid: true, moveable: true, friction: 0.9, size: 15,
                floatOffset: Math.random() * 100
            });
            log("Spawned:", itemTemplate.name);
        };

        select.ondblclick = () => spawnBtn.click();

        container.appendChild(searchInput);
        container.appendChild(select);
        container.appendChild(spawnBtn);
        debugForm.appendChild(container);
        return;
    }

    // SPAWN ENEMY LOGIC
    // SPAWN ENEMY LOGIC
    if (type === 'spawnEnemy') {
        const config = Globals.gameData.enemyConfig || {};
        const variants = config.variants || [];
        const shapes = config.shapes || ['circle', 'square'];
        const colors = config.colors || ['red', 'blue'];

        if (!variants || variants.length === 0) {
            debugForm.innerText = "No enemy variants found in gameData.";
            return;
        }

        const container = document.createElement('div');
        container.style.padding = "10px";

        // Variant Select
        const select = document.createElement('select');
        createInputStyle(select);
        select.style.height = "auto";
        select.style.marginBottom = "10px";

        variants.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v;
            opt.innerText = "Variant: " + v.toUpperCase();
            select.appendChild(opt);
        });
        select.selectedIndex = 0;

        // Helper: Create Labelled Input
        function createLabelledInput(labelText, inputType = 'text', defaultValue = '', options = []) {
            const wrapper = document.createElement('div');
            wrapper.style.marginBottom = "5px";
            wrapper.style.display = "flex";
            wrapper.style.justifyContent = "space-between";
            wrapper.style.alignItems = "center";

            const label = document.createElement('label');
            label.innerText = labelText;
            label.style.fontSize = "12px";
            label.style.color = "#aaa";
            label.style.marginRight = "10px";

            let input;
            if (inputType === 'select') {
                input = document.createElement('select');
                options.forEach(optVal => {
                    const opt = document.createElement('option');
                    opt.value = optVal;
                    opt.innerText = optVal;
                    input.appendChild(opt);
                });
            } else {
                input = document.createElement('input');
                input.type = inputType;
                input.value = defaultValue;
            }

            input.style.width = "60%";
            input.style.background = "#222";
            input.style.border = "1px solid #444";
            input.style.color = "#fff";
            input.style.padding = "2px";

            wrapper.appendChild(label);
            wrapper.appendChild(input);
            container.appendChild(wrapper);
            return input;
        }

        container.appendChild(select);

        const shapeInput = createLabelledInput("Shape", 'select', '', ['random', ...shapes]);
        const colorInput = createLabelledInput("Color", 'select', '', ['random', ...colors]);
        const hpInput = createLabelledInput("HP Override", 'number', '');
        const speedInput = createLabelledInput("Speed Override", 'number', '');

        // Size Dropdown
        const sizeWrapper = document.createElement('div');
        sizeWrapper.style.marginBottom = "5px";
        sizeWrapper.style.display = "flex";
        sizeWrapper.style.justifyContent = "space-between";
        sizeWrapper.style.alignItems = "center";

        const sizeLabel = document.createElement('label');
        sizeLabel.innerText = "Size";
        sizeLabel.style.fontSize = "12px";
        sizeLabel.style.color = "#aaa";
        sizeLabel.style.marginRight = "10px";

        const sizeSelect = document.createElement('select');
        sizeSelect.style.width = "60%";
        sizeSelect.style.background = "#222";
        sizeSelect.style.border = "1px solid #444";
        sizeSelect.style.color = "#fff";
        sizeSelect.style.padding = "2px";

        const sizeOptions = [
            { label: 'Default', value: '' },
            { label: 'Small (0.5)', value: '0.5' },
            { label: 'Medium (1.0)', value: '1.0' },
            { label: 'Large/Big (1.5)', value: '1.5' },
            { label: 'Massive (2.0)', value: '2.0' }
        ];

        sizeOptions.forEach(opt => {
            const el = document.createElement('option');
            el.value = opt.value;
            el.innerText = opt.label;
            sizeSelect.appendChild(el);
        });

        sizeWrapper.appendChild(sizeLabel);
        sizeWrapper.appendChild(sizeSelect);
        container.appendChild(sizeWrapper);

        // Static Checkbox
        const staticWrapper = document.createElement('div');
        staticWrapper.style.marginBottom = "10px";
        staticWrapper.style.display = "flex";
        staticWrapper.style.alignItems = "center";

        const staticInput = document.createElement('input');
        staticInput.type = "checkbox";
        staticInput.id = "debug-spawn-static";
        staticInput.style.marginRight = "10px";

        const staticLabel = document.createElement('label');
        staticLabel.innerText = "Static (No Movement)";
        staticLabel.setAttribute("for", "debug-spawn-static");
        staticLabel.style.fontSize = "12px";
        staticLabel.style.color = "#aaa";

        staticWrapper.appendChild(staticInput);
        staticWrapper.appendChild(staticLabel);
        container.appendChild(staticWrapper);

        const spawnBtn = document.createElement('button');
        spawnBtn.innerText = "SPAWN ENEMY";
        createInputStyle(spawnBtn);
        spawnBtn.style.background = "#e74c3c";
        spawnBtn.style.cursor = "pointer";
        spawnBtn.style.marginTop = "10px";

        spawnBtn.onclick = () => {
            spawnBtn.blur();
            const variant = select.value;
            if (!variant) return;

            const overrides = {};
            if (shapeInput.value !== 'random') overrides.shape = shapeInput.value;
            if (colorInput.value !== 'random') overrides.color = colorInput.value;
            if (hpInput.value) overrides.hp = parseFloat(hpInput.value);
            if (speedInput.value) overrides.speed = parseFloat(speedInput.value);
            if (sizeSelect.value) overrides.size = parseFloat(sizeSelect.value);
            if (staticInput.checked) overrides.moveType = 'static';

            if (Globals.spawnEnemy) {
                // Pass overrides to the global handler
                Globals.spawnEnemy(variant, Globals.player.x + (Math.random() * 200 - 100), Globals.player.y + (Math.random() * 200 - 100), overrides);
                log("Spawned Enemy:", variant, overrides);
            } else {
                console.error("Globals.spawnEnemy not defined.");
            }
        };

        container.appendChild(spawnBtn);
        debugForm.appendChild(container);
        return;
    }

    // ... Simplified Logic for brevity in plan vs actual code ...
    // I will include the other blocks (spawnRoom, spawnEnemy, edit Logic) 
    // but refactored to use Globals.


    // GO TO ROOM: every room, grouped by kind, with its name, hardness, size and file, and a search box
    if (type === 'spawnRoom') {
        pickerForm(debugForm, createInputStyle, {
            title: 'Rooms', button: 'GO TO ROOM', empty: 'No rooms found.',
            load: roomCatalog,
            go: path => {
                log("Debug Loading Room:", path);
                if (Globals.loadRoom) Globals.loadRoom(true, path, true); // restart in that room, keeping your stats
            },
        });
        return;
    }

    // GO TO LEVEL: each level by number and name, with its boss
    if (type === 'level') {
        pickerForm(debugForm, createInputStyle, {
            title: 'Levels', button: 'GO TO LEVEL', empty: 'No levels found.',
            load: async () => [{ label: 'Levels', items: (await levelCatalog()).map(l => ({ path: l.path, text: `${l.n}. ${l.name || 'Level ' + l.n}${l.boss ? ' · boss: ' + l.boss : ''}`, find: `${l.n} ${l.name} ${l.boss}` })) }],
            go: path => {
                log("Debug Loading Level:", path);
                if (Globals.loadRoom) Globals.loadRoom(true, path, true);
            },
        });
        return;
    }

    // PUZZLES: go to any puzzle room, solve the one you're in, and make every level's puzzle rooms turn up
    if (type === 'puzzle') {
        const Pz = Puzzles;
        const bar = document.createElement('div');
        bar.style.cssText = 'display:flex;gap:6px;padding:10px 10px 0';
        const button = (text, colour, fn) => {
            const b = document.createElement('button');
            b.innerText = text;
            createInputStyle(b);
            b.style.background = colour;
            b.style.cursor = 'pointer';
            b.onclick = () => { b.blur(); fn(b); };
            bar.appendChild(b);
            return b;
        };
        button('SOLVE THIS PUZZLE', '#27ae60', () => toast(Pz.solvePuzzle() ? 'PUZZLE SOLVED' : 'NO PUZZLE HERE'));
        const label = () => `PUZZLE ROOMS IN LEVELS: ${Pz.forcePuzzles() ? 'ALWAYS' : 'NORMAL'}`;
        button(label(), '#8e44ad', b => { Pz.forcePuzzles(!Pz.forcePuzzles()); b.innerText = label(); toast(Pz.forcePuzzles() ? 'EVERY LEVEL GETS ITS MOST PUZZLE ROOMS (NEXT LEVEL)' : 'PUZZLE ROOMS BY CHANCE AGAIN'); });
        debugForm.appendChild(bar);
        pickerForm(debugForm, createInputStyle, {
            title: 'Puzzle rooms', button: 'GO TO PUZZLE ROOM', empty: 'No puzzle rooms found.',
            load: async () => (await roomCatalog()).filter(g => g.label === 'Puzzle rooms'),
            go: path => { if (Globals.loadRoom) Globals.loadRoom(true, path, true); },
        });
        return;
    }

    // ROOM TWIST: put any twist (or mixed twist) on the room you are in. Its enemies come back (a few
    // grunts if it had none), so the twist stays on until you beat them.
    if (type === 'twist') {
        pickerForm(debugForm, createInputStyle, {
            title: 'Twists', button: 'TWIST THIS ROOM', empty: 'No twists found.',
            load: async () => {
                const { MODIFIERS } = await import('./RoomModifiers.js');
                const item = ([name, m]) => ({ path: name, text: m.label, find: `${name} ${m.label} ${(m.does || []).join(' ')}` });
                const all = Object.entries(MODIFIERS);
                return [
                    { label: 'Twists', items: all.filter(([, m]) => !m.does).map(item) },
                    { label: 'Mixed twists', items: all.filter(([, m]) => m.does).map(item) },
                ];
            },
            go: name => twistRoom(name),
        });
        return;
    }

    // Edit Object Logic
    const target = (type === 'player') ? Globals.player : Globals.roomData;

    function createFields(parent, obj, path) {
        for (const key in obj) {
            if (key === 'lastShot' || key === 'invulnUntil') continue;

            const value = obj[key];
            const currentPath = path ? `${path}.${key}` : key;

            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                const group = document.createElement('div');
                group.className = 'debug-nested';
                // ... styling ...
                const header = document.createElement('div');
                header.innerText = key;
                header.style.color = '#5dade2';
                header.style.fontSize = '13px';
                header.style.fontWeight = 'bold';
                header.style.marginBottom = '8px';
                header.style.paddingBottom = '4px';
                header.style.borderBottom = '1px solid rgba(93, 173, 226, 0.3)';
                group.appendChild(header);

                group.style.marginBottom = '10px';
                group.style.marginLeft = '10px';

                createFields(group, value, currentPath);
                parent.appendChild(group);
            } else {
                const field = document.createElement('div');
                field.className = 'debug-field';
                field.style.display = 'flex';
                field.style.justifyContent = 'space-between';
                field.style.marginBottom = '5px';

                const label = document.createElement('label');
                label.innerText = key;
                label.style.fontSize = '12px';
                label.style.color = '#aaa';
                field.appendChild(label);

                const input = document.createElement('input');
                // ... input logic ...
                if (typeof value === 'boolean') {
                    input.type = 'checkbox';
                    input.checked = value;
                } else if (typeof value === 'number') {
                    input.type = 'number';
                    input.value = value;
                    input.step = 'any';
                    input.style.width = "60px";
                    input.style.background = "#222";
                    input.style.border = "1px solid #444";
                    input.style.color = "#fff";
                } else {
                    input.type = 'text';
                    input.value = value;
                    input.style.width = "100px";
                    input.style.background = "#222";
                    input.style.border = "1px solid #444";
                    input.style.color = "#fff";
                }

                input.addEventListener('input', (e) => {
                    let newVal = input.type === 'checkbox' ? input.checked : input.value;
                    if (input.type === 'number') newVal = parseFloat(newVal);

                    // Update state
                    let o = type === 'player' ? Globals.player : Globals.roomData;
                    const parts = currentPath.split('.');
                    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
                    o[parts[parts.length - 1]] = newVal;

                    if (key === 'hp' || key === 'luck') updateUI();
                });

                field.appendChild(input);
                parent.appendChild(field);
            }
        }
    }
    createFields(debugForm, target, '');
}

// --- Room and level lists for the debug menu (read once, then kept) ---
const ROOM_GROUPS = [
    { folder: 'special', label: 'Start and special rooms' },
    { folder: 'normal', label: 'Normal rooms' },
    { folder: 'layouts', label: 'Grid layouts' },
    { folder: 'puzzle', label: 'Puzzle rooms' },
    { folder: 'bosses', label: 'Boss rooms' },
    { folder: 'shops', label: 'Shops' },
    { folder: 'secret', label: 'Secret rooms' },
];
let rooms = null, levels = null;
const getJson = url => fetch(url).then(r => r.ok ? r.json() : null).catch(() => null);

async function levelCatalog() {
    if (levels) return levels;
    const list = [];
    for (let n = 0; n < 50; n++) { // levels are numbered from 0 with no gaps
        const path = `json/levels/${n}.json`, data = await getJson(path);
        if (!data) break;
        const bossFile = data.bossRoom && (await getJson(data.bossRoom))?.boss;
        const bossKey = bossFile?.split('/').pop().replace('.json', '');
        list.push({ file: n, n, path, name: data.name, bossRoom: data.bossRoom, next: (await getJson(data.bossRoom || data.startRoom))?.nextLevel, boss: bossKey ? (Globals.enemyTemplates?.[bossKey]?.name || bossKey) : '' });
    }
    // In the order you play them: follow each boss room's nextLevel from level 0 (the files keep their old
    // numbers, so saves still point at the right level: the new ones between the special levels are 11 to 13)
    const ordered = [], byPath = p => list.find(l => l.path === String(p || '').replace(/^\//, ''));
    for (let l = list[0]; l && !ordered.includes(l); l = byPath(l.next)) ordered.push(l);
    list.filter(l => !ordered.includes(l)).forEach(l => ordered.push(l));
    ordered.forEach((l, i) => { l.n = i; });
    return (levels = ordered);
}

const HARD = h => !h ? '' : h <= 3 ? `easy ${h}` : h <= 6 ? `medium ${h}` : `hard ${h}`;

async function roomCatalog() {
    if (rooms) return rooms;
    const lv = await levelCatalog();
    const groups = await Promise.all(ROOM_GROUPS.map(async g => {
        const m = await getJson(`json/rooms/${g.folder}/manifest.json`);
        const ids = (m?.rooms || m?.items || []).map(r => r.includes('/') ? r : `${g.folder}/${r}`);
        const items = await Promise.all(ids.map(async id => {
            const path = `json/rooms/${id}/room.json`, r = await getJson(path) || {};
            const bits = [];
            if (g.folder === 'bosses') {
                const level = lv.find(l => l.bossRoom === path);
                const key = r.boss?.split('/').pop().replace('.json', '');
                bits.push(level ? `Level ${level.n} boss` : 'Boss', key ? (Globals.enemyTemplates?.[key]?.name || key) : (r.rush ? 'boss rush' : r.name));
            } else bits.push(r.name || id.split('/').pop());
            if (r.shape) bits.push(r.shape);
            if (HARD(r.hardness) && g.folder !== 'bosses') bits.push(HARD(r.hardness));
            if (r.width && r.height) bits.push(`${r.width}×${r.height}`);
            const text = `${bits.filter(Boolean).join(' · ')}  (${id})`;
            return { path, text, find: `${text} ${r.description || ''}`, order: g.folder === 'bosses' ? (lv.find(l => l.bossRoom === path)?.n ?? 99) : 0 };
        }));
        if (g.folder === 'bosses') items.sort((x, y) => x.order - y.order);
        return { label: g.label, items };
    }));
    return (rooms = groups.filter(g => g.items.length));
}

// A search box, a grouped list and a button. Double-click or Enter goes too.
function pickerForm(form, style, { title, button, empty, load, go }) {
    const box = document.createElement('div');
    box.style.padding = '10px';
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = `Search ${title.toLowerCase()}...`;
    search.id = 'debug-search';
    style(search);
    const select = document.createElement('select');
    select.id = 'debug-pick';
    style(select);
    select.style.height = 'auto';
    select.size = 16;
    const btn = document.createElement('button');
    btn.innerText = button;
    style(btn);
    btn.style.background = '#3498db';
    btn.style.cursor = 'pointer';
    let groups = [];
    const fill = () => {
        const q = search.value.trim().toLowerCase();
        select.innerHTML = '';
        groups.forEach(g => {
            const items = g.items.filter(i => !q || q.split(/\s+/).every(w => i.find.toLowerCase().includes(w)));
            if (!items.length) return;
            const og = document.createElement('optgroup');
            og.label = `${g.label} (${items.length})`;
            items.forEach(i => { const o = document.createElement('option'); o.value = i.path; o.innerText = i.text; og.appendChild(o); });
            select.appendChild(og);
        });
        if (select.options.length) select.selectedIndex = 0;
    };
    const goNow = () => { btn.blur(); if (select.value) go(select.value); };
    search.oninput = fill;
    search.onkeydown = e => {
        e.stopPropagation(); // (typing here doesn't move the player)
        if (e.key === 'Enter') goNow();
        // Up and down move through the list without leaving the search box
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step && select.options.length) {
            e.preventDefault();
            let i = select.selectedIndex;
            do { i = Math.max(0, Math.min(select.options.length - 1, i + step)); } while (select.options[i].disabled && i > 0 && i < select.options.length - 1);
            select.selectedIndex = i;
            select.options[i].scrollIntoView({ block: 'nearest' });
        }
    };
    select.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') goNow(); };
    select.onkeyup = e => e.stopPropagation();
    search.onkeyup = e => e.stopPropagation();
    select.ondblclick = goNow;
    btn.onclick = goNow;
    box.append(search, select, btn);
    form.appendChild(box);
    select.innerHTML = '<option disabled>Loading...</option>';
    load().then(g => { groups = g; if (!g.some(x => x.items.length)) select.innerHTML = `<option disabled>${empty}</option>`; else fill(); });
}


// Put a twist on the room you are in (Debug menu > Room Twist)
export async function twistRoom(name) {
    const M = await import('./RoomModifiers.js');
    const E = await import('./Enemies.js');
    const room = Globals.roomData;
    if (!room) return;
    log('Debug Room Twist:', name);
    if (!(Array.isArray(room.enemies) ? room.enemies.length : Object.keys(room.enemies || {}).length)) {
        room.enemies = [{ type: 'grunt', count: 3 }];
        delete room.enemyCount; // (the start room says it has none)
    }
    room.modifier = name;
    room.debugTwist = true; // (even a start or shop room)
    room.cleared = false;
    if (M.modifierDoes('wind', name)) room.windAngle = Math.floor(Math.random() * 8) * 45;
    if (M.MODIFIERS[name]?.big && !room.scroll) {
        M.makeScroll(room);
        Globals.canvas.width = room.width;
        Globals.canvas.height = room.height;
        Globals.player.x = room.width / 2;
        Globals.player.y = room.height / 2;
    }
    const here = Globals.levelMap?.[`${Globals.player.roomX},${Globals.player.roomY}`];
    if (here) { delete here.savedEnemies; here.cleared = false; } // (or it brings back the room as you left it)
    Globals.enemies = [];
    Globals.roomFreezeUntil = Date.now() + 500;
    E.spawnEnemies();
}


// ---------- debug actions and their keys ----------
// Ctrl + a key, while the debug tools are allowed (the menu doesn't have to be open). Ctrl, not Cmd: on a Mac
// that leaves every browser shortcut alone. Letters the browser can't give up (W, T, N, Q, R, L) aren't used.
const MOD = '^';
export const DEBUG_KEYS = [
    { id: 'god', code: 'KeyG', label: 'god mode on/off' },
    { id: 'kill', code: 'KeyK', label: 'clear the room' },
    { id: 'heal', code: 'KeyH', label: 'heal to full' },
    { id: 'loadout', code: 'KeyI', label: 'loadout: shotgun, keys, bombs, gold' },
    { id: 'doors', code: 'KeyD', label: 'door outlines on/off' },
    { id: 'log', code: 'KeyO', label: 'on-screen log on/off' },
    { id: 'edit', code: 'KeyE', label: 'edit this room' },
    { id: 'find', code: 'KeyF', label: 'search the list' },
].map(k => ({ ...k, hint: MOD + k.code.slice(3) }));

// A short note by the menu that a key did something (it works with the menu shut too)
function toast(text) {
    let el = document.getElementById('debug-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'debug-toast';
        document.body.appendChild(el);
    }
    el.innerText = text;
    el.classList.remove('show');
    void el.offsetWidth; // (restart the fade)
    el.classList.add('show');
}

export async function runDebugAction(id) {
    const debug = (Globals.gameData.debug ??= {});
    const said = { god: null, kill: 'ROOM CLEARED', heal: 'HEALED', loadout: 'LOADOUT', doors: null, log: null, edit: 'OPENING THE EDITOR', music: null, sfx: null }[id];
    switch (id) {
        case 'god': {
            const on = !DEBUG_FLAGS.GODMODE;
            DEBUG_FLAGS.GODMODE = on;
            debug.godMode = on;          // (used in Entities.js)
            Globals.godMode = on;        // kept when the next level loads its own game data
            log("God Mode:", on);
            toast(`GOD MODE ${on ? 'ON' : 'OFF'}`);
            break;
        }
        case 'music':
            Globals.gameData.music = !Globals.gameData.music;
            Globals.musicMuted = !Globals.gameData.music;
            Save.set(KEYS.SETTING_MUSIC, Globals.gameData.music);
            if (Globals.gameData.music) fadeIn(introMusic, 5000); else fadeOut(introMusic, 2000);
            toast(`MUSIC ${Globals.gameData.music ? 'ON' : 'OFF'}`);
            break;
        case 'sfx':
            Globals.gameData.soundEffects = !Globals.gameData.soundEffects;
            Globals.sfxMuted = !Globals.gameData.soundEffects;
            Save.set(KEYS.SETTING_SFX, Globals.gameData.soundEffects);
            toast(`SOUND EFFECTS ${Globals.gameData.soundEffects ? 'ON' : 'OFF'}`);
            break;
        case 'log': {
            debug.log = !debug.log;
            const saved = Save.json(KEYS.GAME_DATA, {});
            (saved.debug ??= {}).log = debug.log;
            Save.set(KEYS.GAME_DATA, saved);
            applyDebugVisibility();
            toast(`ON-SCREEN LOG ${debug.log ? 'ON' : 'OFF'}`);
            break;
        }
        case 'doors':
            toast(`DOOR OUTLINES ${toggleDoorOutlines() ? 'ON' : 'OFF'}`);
            break;
        case 'kill':
            // Everything that can die, dies (and drops what it would). The ghost and anything indestructible stay.
            // (even just after you came in: the freeze ends now, and it's set back more than a second, or
            // Rooms.js takes a room cleared that fast for a spawn bug and brings them all back)
            Globals.roomFreezeUntil = Math.min(Globals.roomFreezeUntil || 0, Date.now() - 1100);
            (Globals.enemies || []).forEach(en => {
                if (en.isDead || en.indestructible || en.type === 'ghost' || en.isStatDisplay) return;
                Object.assign(en, { hp: 0, frozen: false, invulnerable: false, freezeEnd: 0 });
            });
            Puzzles.solvePuzzle(); // and a puzzle room's puzzle is done
            break;
        case 'heal':
            if (Globals.player) Globals.player.hp = Globals.player.maxHp || Globals.player.hp;
            updateUI();
            break;
        case 'edit': {
            // Open the room you are standing in, in the room editor (a new tab, so the run carries on)
            const room = Globals.roomData || {};
            let target = room._file;
            if (!target) {
                // A room with no file of its own (made by the game): hand the editor a copy
                const copy = JSON.parse(JSON.stringify(room));
                ['_file', '_type', 'templateId'].forEach(k => delete copy[k]);
                Save.set('vv_edit_room', JSON.stringify(copy));
                target = 'current';
            }
            window.open(`editor.html?room=${encodeURIComponent(target)}`, 'vv-editor');
            break;
        }
        case 'loadout':
            await giveLoadout();
            break;
        case 'find':
            document.getElementById('debug-search')?.focus();
            return;
    }
    if (said) toast(said);
    if (debugPage() === 'main' && document.getElementById('debug-panel')?.style.display !== 'none') renderDebugForm();
}

async function giveLoadout() {
    if (!Globals.player) return;
    const inv = (Globals.player.inventory ??= { keys: 0, bombs: 0, redShards: 0, greenShards: 0 });
    inv.keys = (inv.keys || 0) + 5;
    inv.bombs = (inv.bombs || 0) + 5;
    inv.redShards = 1000;
    inv.greenShards = 1000;
    const load = async (path, location, put) => {
        try {
            const res = await fetch(path);
            if (!res.ok) return console.error("Failed to load", path, res.status);
            const data = await res.json();
            if (!data.location) data.location = location;
            put(data);
            saveLoadout();
        } catch (e) { console.error("Loadout fetch error:", path, e); }
    };
    await load('json/rewards/items/guns/player/shotgun.json', 'rewards/items/guns/player/shotgun.json', d => { Globals.gun = d; });
    await load('json/rewards/items/bombs/golden.json', 'rewards/items/bombs/golden.json', d => { Globals.bomb = d; });
    updateUI();
}

// Every key press goes past here first, even from a search box. True if it was a debug key.
export function debugShortcut(e) {
    if (!e.ctrlKey || e.metaKey || e.altKey || e.repeat || !debugAllowed()) return false;
    const n = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (n && DEBUG_PAGES[n - 1]) {
        e.preventDefault();
        if (!debugVisible()) toggleDebug();
        updateDebugEditor();
        showDebugPage(DEBUG_PAGES[n - 1].value, { focus: true });
        return true;
    }
    const k = DEBUG_KEYS.find(k => k.code === e.code);
    if (!k) return false;
    e.preventDefault();
    if (k.id === 'find' && !debugVisible()) { toggleDebug(); updateDebugEditor(); }
    runDebugAction(k.id);
    return true;
}

// In the debug menu: Esc leaves a search box or list and gives the keys back to the game
document.addEventListener('keydown', (e) => {
    if (debugShortcut(e)) { e.stopPropagation(); return; }
    if (e.key !== 'Escape' || !e.target?.closest?.('#debug-panel')) return;
    e.stopPropagation();
    e.target.blur();
    Globals.canvas?.focus();
}, true);
