import { applyDebugVisibility, doorOutlinesOn, toggleDoorOutlines } from './HUD.js';
import { Globals } from './Globals.js';
import { JSON_PATHS, DEBUG_FLAGS } from './Constants.js';
import { SFX, introMusic, fadeIn, fadeOut } from './Audio.js'; // Assuming SFX is exported
import { log } from './Utils.js';
import { updateUI } from './UI.js';
import { saveLoadout, Save, KEYS, wipeEverything } from './Persistence.js';

export function updateDebugEditor() {
    // const selector = Globals.elements.debugSelect;
    const selector = document.getElementById('debug-select');
    if (!selector) return;

    // Only populate if empty
    if (selector.options.length === 0) {
        const options = [
            { value: 'main', label: "Main Menu" },
            { value: 'player', label: "Player Data" },
            { value: 'room', label: "Room Data" },
            { value: 'spawn', label: "Spawn Item" },
            { value: 'spawnEnemy', label: "Spawn Enemy" },
            { value: 'spawnRoom', label: "Go to Room" },
            { value: 'level', label: "Go to Level" },
            { value: 'twist', label: "Room Twist" }
        ];

        options.forEach(opt => {
            const el = document.createElement('option');
            el.value = opt.value;
            el.innerText = opt.label;
            selector.appendChild(el);
        });

        selector.onchange = () => {
            renderDebugForm();
        };

        // Initial Render
        renderDebugForm();
    }
}

export function renderDebugForm() {
    // const debugForm = Globals.elements.debugForm;
    const debugForm = document.getElementById('debug-form');
    // const debugSelect = Globals.elements.debugSelect;
    const debugSelect = document.getElementById('debug-select');

    if (!debugForm || !debugSelect) return;
    debugForm.innerHTML = '';


    const type = debugSelect.value;

    function createInputStyle(el) {
        el.style.width = "100%";
        el.style.marginBottom = "10px";
        el.style.background = "#333";
        el.style.color = "#fff";
        el.style.border = "1px solid #555";
        el.style.padding = "5px";
    }

    // MAIN MENU
    if (type === 'main') {
        const createBtn = (label, color, onClick) => {
            const btn = document.createElement('button');
            btn.innerText = label;
            createInputStyle(btn);
            if (color) btn.style.background = color;
            btn.style.cursor = "pointer";
            btn.onclick = () => { btn.blur(); onClick(); };
            debugForm.appendChild(btn);
        };



        const musicState = Globals.gameData.music ? 'ON' : 'OFF';
        createBtn(`TOGGLE MUSIC (${musicState}) (7 key)`, "#3498db", () => {
            // Toggle Config
            Globals.gameData.music = !Globals.gameData.music;
            // Sync Runtime Mute
            Globals.musicMuted = !Globals.gameData.music;

            Save.set(KEYS.SETTING_MUSIC, Globals.gameData.music);

            if (Globals.gameData.music) {
                log("Music Enabled");
                fadeIn(introMusic, 5000);
            } else {
                log("Music Disabled");
                fadeOut(introMusic, 2000);
            }
            renderDebugForm();
        });

        const sfxState = Globals.gameData.soundEffects ? 'ON' : 'OFF';
        createBtn(`TOGGLE SFX (${sfxState}) (8 key)`, "#9b59b6", () => {
            // Toggle Config
            Globals.gameData.soundEffects = !Globals.gameData.soundEffects;
            // Sync Runtime Mute
            Globals.sfxMuted = !Globals.gameData.soundEffects;

            Save.set(KEYS.SETTING_SFX, Globals.gameData.soundEffects);
            log(Globals.gameData.soundEffects ? "SFX Enabled" : "SFX Disabled");
            renderDebugForm();
        });

        const godModeState = DEBUG_FLAGS.GODMODE ? 'ON' : 'OFF';
        createBtn(`GOD MODE (${godModeState})`, "#f39c12", () => {
            const newVal = !DEBUG_FLAGS.GODMODE;
            DEBUG_FLAGS.GODMODE = newVal;

            // Sync to Game Data (used in Entities.js)
            if (!Globals.gameData.debug) Globals.gameData.debug = {};
            Globals.gameData.debug.godMode = newVal;
            Globals.godMode = newVal; // kept when the next level loads its own game data

            log("God Mode:", newVal);
            renderDebugForm();
        });

        createBtn("NEW GAME (RESET & RELOAD)", "#2ecc71", () => {
            if (confirm("Reset game data and reload?")) {
                wipeEverything();
                location.reload();
            }
        });

        const logState = Globals.gameData.debug?.log ? 'ON' : 'OFF';
        createBtn(`TOGGLE ON-SCREEN LOG (${logState})`, "#7f8c8d", () => {
            if (!Globals.gameData.debug) Globals.gameData.debug = {};
            Globals.gameData.debug.log = !Globals.gameData.debug.log;

            // Persist (simplified)
            let saved = Save.json(KEYS.GAME_DATA, {});
            if (!saved.debug) saved.debug = {};
            saved.debug.log = Globals.gameData.debug.log;
            Save.set(KEYS.GAME_DATA, saved);
            // Immediate DOM update
            applyDebugVisibility();

            log(`On-Screen Log: ${Globals.gameData.debug.log ? 'ENABLED' : 'DISABLED'}`);
            renderDebugForm();
        });

        createBtn(`SHOW DOOR OUTLINES (${doorOutlinesOn() ? 'ON' : 'OFF'})`, "#8e44ad", () => {
            toggleDoorOutlines();
            renderDebugForm();
        });

        // Open the room you are standing in, in the room editor (a new tab, so the run carries on)
        createBtn(`EDIT THIS ROOM (${Globals.roomData?.templateId || Globals.roomData?.name || 'room'})`, "#16a085", () => {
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
        });

        createBtn("LOAD MATRIX ROOM", "#c0392b", () => {
            const path = "json/rooms/secret/matrix/room.json";
            log("Debug Loading Matrix Room:", path);
            if (Globals.gameData) Globals.gameData.startRoom = null;
            if (window.DEBUG_FLAGS) window.DEBUG_FLAGS.TEST_ROOM = true;
            if (Globals.loadRoom) Globals.loadRoom(true, path, true);
        });

        createBtn("SPAWN LOADOUT (Shotgun/Keys/Bombs/Gold)", "#e67e22", async () => {
            log("Debug Spawn Button Clicked");
            if (!Globals.player) {
                console.error("Globals.player is undefined!");
                return;
            }

            // 1. Inventory
            if (!Globals.player.inventory) Globals.player.inventory = { keys: 0, bombs: 0, redShards: 0, greenShards: 0 };

            log("Current Inventory (Before):", JSON.stringify(Globals.player.inventory));
            Globals.player.inventory.keys = (Globals.player.inventory.keys || 0) + 5;
            Globals.player.inventory.bombs = (Globals.player.inventory.bombs || 0) + 5;
            Globals.player.inventory.redShards = 1000;
            Globals.player.inventory.greenShards = 1000;
            log("Updated Inventory (After):", Globals.player.inventory.keys, Globals.player.inventory.bombs);
            log("Added 5 Keys & 5 Bombs");

            // 2. Shotgun
            try {
                log("Fetching Shotgun...");
                const res = await fetch('json/rewards/items/guns/player/shotgun.json');
                if (res.ok) {
                    const gunData = await res.json();
                    if (!gunData.location) gunData.location = 'rewards/items/guns/player/shotgun.json';
                    Globals.gun = gunData;
                    saveLoadout();
                    log("Shotgun Loaded:", gunData);
                    log("Equipped Shotgun!");
                } else {
                    console.error("Failed to load shotgun json. Status:", res.status);
                }
            } catch (e) { console.error("Shotgun fetch error:", e); }

            // 3. Golden Bomb
            try {
                log("Fetching Golden Bomb...");
                const res = await fetch('json/rewards/items/bombs/golden.json');
                if (res.ok) {
                    const bombData = await res.json();
                    if (!bombData.location) bombData.location = 'rewards/items/bombs/golden.json';
                    Globals.bomb = bombData;
                    saveLoadout();
                    log("Golden Bomb Loaded:", bombData);
                    log("Equipped Golden Bomb!");
                } else {
                    console.error("Failed to load golden bomb json. Status:", res.status);
                }
            } catch (e) { console.error("Golden Bomb fetch error:", e); }

            updateUI();
            log("UI Updated called");
        });

        return;
    }

    // SPAWN LOGIC
    if (type === 'spawn') {
        // Assume allItemTemplates is global or in Globals. 
        // Logic.js used window.allItemTemplates. We should encourage Globals.itemTemplates.
        // For now, fallback to window if Globals missing.
        const items = window.allItemTemplates || Globals.itemTemplates;

        if (!items) {
            debugForm.innerText = "No items loaded.";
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
        list.push({ n, path, name: data.name, bossRoom: data.bossRoom, boss: bossKey ? (Globals.enemyTemplates?.[bossKey]?.name || bossKey) : '' });
    }
    return (levels = list);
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
    search.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') goNow(); }; // (typing here doesn't move the player)
    search.onkeyup = e => e.stopPropagation();
    select.ondblclick = goNow;
    btn.onclick = goNow;
    box.append(search, select, btn);
    form.appendChild(box);
    select.innerHTML = '<option disabled>Loading...</option>';
    load().then(g => { groups = g; if (!g.some(x => x.items.length)) select.innerHTML = `<option disabled>${empty}</option>`; else fill(); });
}


// Put a twist on the room you are in (Debug menu > Room Twist)
async function twistRoom(name) {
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
