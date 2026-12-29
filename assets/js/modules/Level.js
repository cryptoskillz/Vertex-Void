import { enemyEntries } from './RushWaves.js';
import { Globals } from './Globals.js';
import { log } from './Utils.js';
import { applyLayout } from './Obstacles.js';
import { spreadModifiers } from './RoomModifiers.js';
import { isMaze } from './Maze.js';
import { mirrorRoom } from './RoomGrid.js';
import { forcePuzzles } from './Puzzles.js';

// Optional side rooms, and the room type each one's template is tagged with
const EXTRA_ROOMS = [
    { key: 'itemRoom', type: 'item' },
    { key: 'challengeRoom', type: 'challenge' },
    { key: 'sacrificeRoom', type: 'sacrifice' },
];

// The start room is only ever the first room (0,0) of a level, and never a boss room
export function isStartRoom(room = Globals.roomData, roomX = Globals.player?.roomX, roomY = Globals.player?.roomY) {
    return !!room && roomX === 0 && roomY === 0 && !room.isBoss && (room._type === 'start' || room.type === 'start');
}

// Plain room used when a level has no room pool (e.g. levels 2 and 3)
function makeEmptyRoom(width = 800, height = 600) {
    return { name: "", description: "", hardness: 0, enemies: [], enemyCount: 0, doors: {}, width, height };
}

// Breadth-first distance (in rooms) from the start room to every room in the map
export function roomDistances(coords, dirs) {
    const all = new Set(coords);
    const dist = { "0,0": 0 };
    const queue = ["0,0"];
    while (queue.length) {
        const c = queue.shift();
        const [x, y] = c.split(',').map(Number);
        for (const d of dirs) {
            const n = `${x + d.dx},${y + d.dy}`;
            if (all.has(n) && dist[n] === undefined) { dist[n] = dist[c] + 1; queue.push(n); }
        }
    }
    coords.forEach(c => { if (dist[c] === undefined) dist[c] = 0; });
    return dist;
}

// Pick a normal room for a spot `depth` of the way (0..1) from the start to the furthest room.
// Rooms whose hardness is close to the target for that depth are likelier, the target
// ramps from the level's minHardness to maxHardness (defaults: the pool's own range),
// and rooms already used in this level are less likely, so a level doesn't repeat itself.
export function pickNormalTemplate(pool, depth = 0, uses = new Map()) {
    const level = Globals.gameData || {};
    const hard = t => Number(t.hardness) || 0;
    let candidates = pool;
    if (level.minHardness !== undefined || level.maxHardness !== undefined) {
        const lo = level.minHardness ?? -Infinity, hi = level.maxHardness ?? Infinity;
        const inRange = pool.filter(t => hard(t) >= lo && hard(t) <= hi);
        if (inRange.length) candidates = inRange;
    }
    if (!candidates.length) return null;
    const hs = candidates.map(hard);
    const lo = level.minHardness ?? Math.min(...hs), hi = level.maxHardness ?? Math.max(...hs);
    const target = lo + (hi - lo) * Math.max(0, Math.min(1, depth || 0));
    const weights = candidates.map(t => (1 / (1 + Math.abs(hard(t) - target))) * Math.pow(0.35, uses.get(t) || 0));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Globals.random() * total;
    let chosen = candidates[candidates.length - 1];
    for (let i = 0; i < candidates.length; i++) {
        r -= weights[i];
        if (r < 0) { chosen = candidates[i]; break; }
    }
    uses.set(chosen, (uses.get(chosen) || 0) + 1);
    return chosen;
}

// Does the room place anything at fixed x/y? Those rooms keep their authored size unless they list sizes
function hasFixedPositions(room) {
    return JSON.stringify([enemyEntries(room), room.switches || [], room.chests || [], room.obstacles || []]).includes('"x"');
}

// Give a room instance one of its size variants: its own "sizes" list, or the level's
// "roomSizes" list for rooms that don't place things at fixed positions. Fixed positions
// are scaled with the room so turrets etc. keep their layout.
export function applySizeVariant(room, template = room) {
    const level = Globals.gameData || {};
    let options = Array.isArray(template.sizes) && template.sizes.length ? template.sizes : null;
    if (!options && Array.isArray(level.roomSizes) && level.roomSizes.length && !template.fixedSize && !hasFixedPositions(template)) {
        options = level.roomSizes;
    }
    if (!options) return room;
    const baseW = template.width || 800, baseH = template.height || 600;
    const all = [[baseW, baseH], ...options.map(s => Array.isArray(s) ? s : [s.width, s.height])]
        .filter(([w, h]) => w > 0 && h > 0);
    const [w, h] = all[Math.floor(Globals.random() * all.length)];
    if (w === baseW && h === baseH) return room;
    const sx = w / baseW, sy = h / baseH;
    const scale = o => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) { o.forEach(scale); return; }
        if (typeof o.x === 'number') o.x = Math.round(o.x * sx);
        if (typeof o.y === 'number') o.y = Math.round(o.y * sy);
        Object.keys(o).forEach(k => { if (o[k] && typeof o[k] === 'object') scale(o[k]); });
    };
    [room.enemies, room.switches, room.chests, room.rush?.waves].forEach(scale);
    // Authored obstacles stretch with the room
    (room.obstacles || []).forEach(o => {
        o.x = Math.round(o.x * sx); o.y = Math.round(o.y * sy);
        o.w = Math.round(o.w * sx); o.h = Math.round(o.h * sy);
    });
    if (room.doors) Object.values(room.doors).forEach(d => { if (!d) return; delete d.x; delete d.y; });
    room.width = w;
    room.height = h;
    return room;
}

// Level JSON "noShortcuts": the path only touches the rooms before and after it, and every other room
// keeps just the one door that leads back towards it.
function closeShortcuts(dirs) {
    const map = Globals.levelMap, path = Globals.goldenPath;
    const beside = (c, d) => c.split(',').map((v, i) => Number(v) + (i ? d.dy : d.dx)).join(',');
    const open = (c, d) => map[c].roomData.doors[d.name]?.active && map[beside(c, d)]?.roomData.doors[d.opposite]?.active;

    // Walk outwards from the path (never from the last room), keeping the first door found into each room
    const kept = new Set(), seen = new Set(path);
    const keep = (a, b) => { kept.add(`${a}>${b}`); kept.add(`${b}>${a}`); };
    path.slice(1).forEach((c, i) => keep(path[i], c));
    const queue = path.slice(0, -1);
    while (queue.length) {
        const c = queue.shift();
        dirs.forEach(d => {
            const n = beside(c, d);
            if (!map[n] || seen.has(n) || !open(c, d)) return;
            seen.add(n);
            keep(c, n);
            queue.push(n);
        });
    }
    Object.keys(map).forEach(c => dirs.forEach(d => {
        const n = beside(c, d), door = map[c].roomData.doors[d.name];
        if (!map[n] || !door || kept.has(`${c}>${n}`)) return;
        door.active = 0;
        door.unbombable = true;
    }));
}

// A maze's path can wind back past itself. Two gold rooms only get a door between them when one follows the
// other, or the maze would lead you round in circles through rooms you have already done.
function closeLoops(dirs) {
    const map = Globals.levelMap, path = Globals.goldenPath;
    path.forEach((c, i) => {
        const [x, y] = c.split(',').map(Number);
        dirs.forEach(d => {
            const step = path.indexOf(`${x + d.dx},${y + d.dy}`), door = map[c].roomData.doors[d.name];
            if (step === -1 || Math.abs(step - i) === 1 || !door) return;
            door.active = 0;
            door.unbombable = true;
        });
    });
}

export function generateLevel(length, attempt = 0) {
    let path = ["0,0"];
    let cx = 0, cy = 0;
    const dirs = [
        { dx: 0, dy: -1, name: "top", opposite: "bottom" },
        { dx: 0, dy: 1, name: "bottom", opposite: "top" },
        { dx: -1, dy: 0, name: "left", opposite: "right" },
        { dx: 1, dy: 0, name: "right", opposite: "left" }
    ];

    // 1. Generate Golden Path. It can walk itself into a corner and come out short; a level
    // without shortcuts and a maze are all about the distance, so there it tries again.
    for (let tries = 0; tries < (Globals.gameData.noShortcuts || isMaze() ? 50 : 1) && path.length <= length; tries++) {
        path = ["0,0"];
        cx = cy = 0;
        for (let i = 0; i < length; i++) {
            let possible = dirs.filter(d => !path.includes(`${cx + d.dx},${cy + d.dy}`));
            if (possible.length === 0) break;
            let move = possible[Math.floor(Globals.random() * possible.length)];
            cx += move.dx;
            cy += move.dy;
            path.push(`${cx},${cy}`);
        }
    }

    Globals.goldenPath = [...path];
    Globals.goldenPathIndex = 0;
    Globals.goldenPathFailed = false;
    Globals.wrongTurns = 0;
    Globals.bossCoord = path[path.length - 1];
    Globals.trophyCoord = null;
    Globals.homeCoord = null;
    Globals.matrixCoord = null;
    Globals.secretRooms = {};

    // In a maze the side rooms are never entered, so anything worth finding hangs off the golden path itself
    const reachable = (x, y) => !isMaze() || dirs.some(d => {
        const n = `${x + d.dx},${y + d.dy}`;
        return n !== Globals.bossCoord && Globals.goldenPath.includes(n);
    });
    const canHost = c => !isMaze() || Globals.goldenPath.includes(c);

    // 2. Add Branches (Dead Ends)
    let fullMapCoords = [...path];
    path.forEach((coord, i) => {
        if (coord === Globals.bossCoord || coord === "0,0") return;

        // 50% chance to start a branch from this node (a maze always has some, or there is no wrong way to go)
        if (Globals.random() > 0.5 || (isMaze() && i % 3 === 1)) {
            const branchLength = Math.floor(Globals.random() * 3) + 1; // 1 to 3 rooms deep
            let bx = parseInt(coord.split(',')[0]);
            let by = parseInt(coord.split(',')[1]);

            for (let b = 0; b < branchLength; b++) {
                // Find valid moves from current branch tip
                let possible = dirs.filter(d => !fullMapCoords.includes(`${bx + d.dx},${by + d.dy}`));
                if (possible.length === 0) break; // Stuck, stop branching

                let move = possible[Math.floor(Globals.random() * possible.length)];
                bx += move.dx;
                by += move.dy;
                fullMapCoords.push(`${bx},${by}`);
            }
        }
    });

    // 3. Initialize levelMap with room data
    Globals.levelMap = {};
    Globals.runaways = []; // enemies that ran off through an escape this level (they wait in the boss room, Escape.js)

    // Helper to find specific types
    const findStartTemplate = () => {
        const templates = Globals.roomTemplates;
        // 0. Explicit loaded start room (tagged with _type = 'start')
        const allKeys = Object.keys(templates).sort();
        const explicitStart = allKeys.find(k => templates[k]._type === 'start');
        if (explicitStart) return templates[explicitStart];

        // 1. Try explicit "start" (legacy or named)
        if (templates["start"]) return templates["start"];
        if (templates["rooms/start/room.json"]) return templates["rooms/start/room.json"];
        if (templates["rooms/start.json"]) return templates["rooms/start.json"];

        // 2. Try to find any room with "start" in name/ID
        const startKey = allKeys.find(k => k.toLowerCase().includes('start'));
        if (startKey) return templates[startKey];

        // 3. Fallback: Take the first "normal" room available
        const keys = allKeys.filter(k =>
            !templates[k]._type || templates[k]._type !== 'boss'
        );
        if (keys.length > 0) return templates[keys[0]];

        return null; // Fatal
    };

    const findBossTemplate = () => {
        const templates = Globals.roomTemplates;
        // 1. Try explicit "boss" (legacy)
        if (templates["boss"]) return templates["boss"];

        // 2. Try any room tagged as boss (from bossrooms list)
        const allKeys = Object.keys(templates).sort();
        const bossKey = allKeys.find(k => templates[k]._type === 'boss');
        if (bossKey) {
            log("Found Boss Template:", bossKey);
            return templates[bossKey];
        }

        // 3. Fallback
        if (Globals.gameData.bossRoom !== "" && Globals.gameData.bossRoom !== null) {
            console.warn("No Boss Template found. Using last available.");
        }
        // keys is already sorted via allKeys if we used it, otherwise sort here
        const keys = Object.keys(templates).sort();
        return templates[keys[keys.length - 1]];
    };

    const startTmpl = findStartTemplate();
    const bossTmpl = findBossTemplate();

    // Upgrade Room Logic
    let upgradeCoord = null;
    let upgradeTmpl = null;

    if (Globals.isUpgradeUnlocked && Globals.gameData.upgradeRoom && typeof Globals.gameData.upgradeRoom === 'object' && Globals.gameData.upgradeRoom.room) {
        const tmplPath = Globals.gameData.upgradeRoom.room;
        const cleanPath = tmplPath.startsWith('/') ? tmplPath.substring(1) : tmplPath;
        upgradeTmpl = Globals.roomTemplates[cleanPath] || Globals.roomTemplates[tmplPath];
        if (!upgradeTmpl) {
            const key = Object.keys(Globals.roomTemplates).find(k => k.includes(cleanPath) || cleanPath.includes(k));
            if (key) upgradeTmpl = Globals.roomTemplates[key];
        }
        if (upgradeTmpl) {
            // Prefer left of start, but never on the golden path (it would replace a required room)
            const startNeighbours = ["-1,0", "1,0", "0,-1", "0,1"];
            upgradeCoord = startNeighbours.find(c => !Globals.goldenPath.includes(c)) || null;
            if (upgradeCoord && !fullMapCoords.includes(upgradeCoord)) {
                fullMapCoords.push(upgradeCoord);
            }
            log("Upgrade Room forced to left of start:", upgradeCoord);
        } else {
            log("Missing Upgrade Room Template:", tmplPath);
        }
    }

    // Shop Placement Logic
    const findShopTemplate = () => {
        const templates = Globals.roomTemplates;
        // 1. Try explicit "shop" (legacy)
        if (templates["shop"]) return templates["shop"];

        // 2. Try any room tagged as shop
        const allKeys = Object.keys(templates).sort();
        const shopKey = allKeys.find(k => templates[k]._type === 'shop');
        if (shopKey) {
            log("Found Shop Template:", shopKey);
            return templates[shopKey];
        }
        return null;
    };

    const shopTmpl = findShopTemplate();
    let shopCoord = null;

    if (shopTmpl && Globals.gameData.shop && Globals.gameData.shop.active) {
        // Find candidates: Any room that is NOT Start and NOT Boss
        // Priority: Dead Ends (1 neighbor) AND Distance > 1 from Start
        let candidates = fullMapCoords.filter(c => {
            if (c === "0,0" || c === Globals.bossCoord || c === upgradeCoord) return false;
            // Shop doors are key-locked, so it must never sit on the golden path
            if (Globals.goldenPath.includes(c)) return false;

            const [x, y] = c.split(',').map(Number);

            // Prevent spawning next to start (locked door issue)
            if (Math.abs(x) + Math.abs(y) <= 1) return false;
            if (!reachable(x, y)) return false;

            let neighbors = 0;
            dirs.forEach(d => {
                if (fullMapCoords.includes(`${x + d.dx},${y + d.dy}`)) neighbors++;
            });
            return neighbors === 1;
        });

        if (candidates.length > 0) {
            shopCoord = candidates[Math.floor(Globals.random() * candidates.length)];
            log("Shop placed at (Dead End):", shopCoord);
        } else {
            // Fallback: Pick random valid (Distance > 1)
            let backup = fullMapCoords.filter(c => {
                if (c === "0,0" || c === Globals.bossCoord || c === upgradeCoord) return false;
                if (Globals.goldenPath.includes(c)) return false;
                const [x, y] = c.split(',').map(Number);
                return (Math.abs(x) + Math.abs(y) > 1) && reachable(x, y);
            });

            if (backup.length > 0) {
                shopCoord = backup[Math.floor(Globals.random() * backup.length)];
                log("Shop placed at (Random - No DeadEnd):", shopCoord);
            } else {
                // Last resort: grow a new dead end off the golden path for the shop
                for (const host of Globals.goldenPath) {
                    if (host === Globals.bossCoord) continue;
                    const [hx, hy] = host.split(',').map(Number);
                    const spot = dirs
                        .map(d => `${hx + d.dx},${hy + d.dy}`)
                        .find(c => {
                            if (fullMapCoords.includes(c) || c === upgradeCoord) return false;
                            const [x, y] = c.split(',').map(Number);
                            return Math.abs(x) + Math.abs(y) > 1;
                        });
                    if (spot) {
                        shopCoord = spot;
                        fullMapCoords.push(spot);
                        log("Shop placed at (New Dead End):", shopCoord, "off", host);
                        break;
                    }
                }
            }
        }
    }

    // Optional rooms off the side of the level (level JSON "itemRoom", "challengeRoom", "sacrificeRoom":
    // { "active": true, "chance": 0.5 }). Each takes a dead end off the golden path, or grows a new one.
    const extraCoords = {}, extraHosts = {};
    const taken = c => c === "0,0" || c === Globals.bossCoord || c === upgradeCoord || c === shopCoord || !!extraCoords[c];
    EXTRA_ROOMS.forEach(({ key, type }) => {
        const cfg = Globals.gameData[key];
        if (!cfg || !cfg.active) return;
        const tmpl = Object.values(Globals.roomTemplates).find(t => t._type === type);
        if (!tmpl) return;
        if (cfg.chance !== undefined && Globals.random() >= cfg.chance) return;
        const neighbours = c => { const [x, y] = c.split(',').map(Number); return dirs.filter(d => fullMapCoords.includes(`${x + d.dx},${y + d.dy}`)).length; };
        const ends = fullMapCoords.filter(c => {
            if (taken(c) || Globals.goldenPath.includes(c)) return false;
            const [x, y] = c.split(',').map(Number);
            return neighbours(c) === 1 && Math.abs(x) + Math.abs(y) > 1 && reachable(x, y);
        });
        let spot = ends.length ? ends[Math.floor(Globals.random() * ends.length)] : null;
        if (!spot) {
            // Grow a new dead end off the golden path
            for (const host of Globals.goldenPath.slice(1, -1)) {
                const [hx, hy] = host.split(',').map(Number);
                spot = dirs.map(d => `${hx + d.dx},${hy + d.dy}`).find(c => !fullMapCoords.includes(c) && !taken(c) && neighbours(c) === 1) || null;
                if (spot) { fullMapCoords.push(spot); break; }
            }
        }
        if (spot) {
            extraCoords[spot] = tmpl;
            // Its one way in (rooms placed later may end up beside it, but never get a door into it)
            const [sx, sy] = spot.split(',').map(Number);
            extraHosts[spot] = dirs.map(d => `${sx + d.dx},${sy + d.dy}`).find(c => fullMapCoords.includes(c));
            log(`${type} room placed at:`, spot);
        }
    });
    Globals.extraRooms = Object.fromEntries(Object.entries(extraCoords).map(([c, t]) => [c, t._type]));

    // 3. New Special Room Logic (Trophy Hub)
    let trophyCoord = null;

    // A. Spawn Trophy Room (Secret)
    if (Globals.gameData.trophyRoom && Globals.gameData.trophyRoom.active) {
        const tmplPath = Globals.gameData.trophyRoom.room;
        log("Trying to spawn Trophy Room:", tmplPath);

        // Find best candidate for trophy room (limit distance to not be too close to start)
        const candidates = fullMapCoords.filter(c => {
            if (c === "0,0" || c === Globals.bossCoord || c === shopCoord || c === upgradeCoord || extraCoords[c]) return false;
            if (!canHost(c)) return false;
            const [hx, hy] = c.split(',').map(Number);

            // 1. Can we place Trophy Room HERE? (Host needs >= 1 free neighbor)
            const hostFreeSpots = dirs.filter(d => !fullMapCoords.includes(`${hx + d.dx},${hy + d.dy}`));
            if (hostFreeSpots.length === 0) return false;

            // 2. Can the Trophy Room support sub-rooms (Home + Matrix)?
            // We need to check EACH potential Trophy Room spot
            // If ANY spot works, this candidate is valid
            let needed = 0;
            if (Globals.gameData.homeRoom?.active) needed++;
            if (Globals.gameData.matrixRoom?.active) needed++;

            // Check if ANY of the free spots around Host can accommodate the sub-rooms
            const validSpot = hostFreeSpots.some(move => {
                const tx = hx + move.dx;
                const ty = hy + move.dy;
                // Check free neighbors around Trophy Room (excluding the one back to Host)
                let tFree = 0;
                dirs.forEach(td => {
                    const nx = tx + td.dx;
                    const ny = ty + td.dy;
                    // It's free if not in map AND not the host we came from (already covered by map check since host is in map)
                    if (!fullMapCoords.includes(`${nx},${ny}`)) tFree++;
                });
                return tFree >= needed;
            });

            return validSpot;
        });

        if (candidates.length > 0) {
            const hostCoord = candidates[Math.floor(Globals.random() * candidates.length)];
            const [hx, hy] = hostCoord.split(',').map(Number);

            // Find spot for Trophy Room (re-run logic to pick valid one)
            let needed = 0;
            if (Globals.gameData.homeRoom?.active) needed++;
            if (Globals.gameData.matrixRoom?.active) needed++;

            const hostFreeSpots = dirs.filter(d => !fullMapCoords.includes(`${hx + d.dx},${hy + d.dy}`));
            // Filter spots that can support sub-rooms
            const validSpots = hostFreeSpots.filter(move => {
                const tx = hx + move.dx;
                const ty = hy + move.dy;
                let tFree = 0;
                dirs.forEach(td => {
                    const nx = tx + td.dx;
                    const ny = ty + td.dy;
                    if (!fullMapCoords.includes(`${nx},${ny}`)) tFree++;
                });
                return tFree >= needed;
            });

            if (validSpots.length > 0) {
                const move = validSpots[Math.floor(Globals.random() * validSpots.length)];
                trophyCoord = `${hx + move.dx},${hy + move.dy}`;

                fullMapCoords.push(trophyCoord);
                log("Trophy Room placed at:", trophyCoord, "connected to", hostCoord);

                Globals.trophyCoord = trophyCoord;
                Globals.secretRooms = Globals.secretRooms || {};
                Globals.secretRooms[trophyCoord] = tmplPath;

                // B. Attach Home Room to Trophy Room
                if (Globals.gameData.homeRoom && Globals.gameData.homeRoom.active) {
                    const homePath = Globals.gameData.homeRoom.room;
                    // Find free spot around Trophy Room
                    const tSpots = dirs.filter(d => !fullMapCoords.includes(`${(hx + move.dx) + d.dx},${(hy + move.dy) + d.dy}`));
                    if (tSpots.length > 0) {
                        const hMove = tSpots[0]; // Just take first
                        const homeCoord = `${(hx + move.dx) + hMove.dx},${(hy + move.dy) + hMove.dy}`;
                        fullMapCoords.push(homeCoord);
                        Globals.homeCoord = homeCoord;
                        Globals.secretRooms[homeCoord] = homePath;
                        // Mark connection type? For now just secret room logic handles it
                        log("Home Room attached to Trophy Room at:", homeCoord);
                    }
                }

                // C. Attach Matrix Room to Trophy Room
                if (Globals.gameData.matrixRoom && Globals.gameData.matrixRoom.active) {
                    const matrixPath = Globals.gameData.matrixRoom.room;
                    // Recalculate free spots (Home might have taken one)
                    const tSpots = dirs.filter(d => !fullMapCoords.includes(`${(hx + move.dx) + d.dx},${(hy + move.dy) + d.dy}`));
                    if (tSpots.length > 0) {
                        const mMove = tSpots[0];
                        const matrixCoord = `${(hx + move.dx) + mMove.dx},${(hy + move.dy) + mMove.dy}`;
                        fullMapCoords.push(matrixCoord);
                        Globals.matrixCoord = matrixCoord;
                        Globals.secretRooms[matrixCoord] = matrixPath;
                        log("Matrix Room attached to Trophy Room at:", matrixCoord);
                    }
                }
            }
        }
    }

    // Legacy Secret Room Logic (keep for other levels or generic secrets)
    // Filter out Trophy/Home/Matrix rooms from being spawned generically,
    // as they are handled by the cluster logic above.
    let secretRoomTemplates = Globals.gameData.secretrooms || [];
    secretRoomTemplates = secretRoomTemplates.filter(tmplPath => {
        if (!tmplPath) return false;
        if (Globals.gameData.trophyRoom && Globals.gameData.trophyRoom.active && (tmplPath.includes(Globals.gameData.trophyRoom.room) || Globals.gameData.trophyRoom.room.includes(tmplPath))) return false;
        if (Globals.gameData.homeRoom && Globals.gameData.homeRoom.active && (tmplPath.includes(Globals.gameData.homeRoom.room) || Globals.gameData.homeRoom.room.includes(tmplPath))) return false;
        if (Globals.gameData.matrixRoom && Globals.gameData.matrixRoom.active && (tmplPath.includes(Globals.gameData.matrixRoom.room) || Globals.gameData.matrixRoom.room.includes(tmplPath))) return false;
        return true;
    });

    if (secretRoomTemplates.length > 0) {
        secretRoomTemplates.forEach(templatePath => {
            // ... (rest of legacy logic)
            // Find candidates: Any room that is NOT Start, NOT Boss, NOT Shop
            let candidates = fullMapCoords.filter(c => {
                if (c === "0,0" || c === Globals.bossCoord || c === shopCoord || c === upgradeCoord) return false;
            if (!canHost(c)) return false;
                if (Globals.secretRooms[c]) return false; // home and matrix walls can't be bombed, so it could be unreachable
                if (extraCoords[c]) return false; // side rooms keep their one door

                const [x, y] = c.split(',').map(Number);

                // Allow spawning near start, but prefer distance > 1

                // Must have at least one free spot neighboring it to place the secret room
                let hasFreeNeighbor = false;
                dirs.forEach(d => {
                    const nx = x + d.dx;
                    const ny = y + d.dy;
                    if (!fullMapCoords.includes(`${nx},${ny}`)) {
                        hasFreeNeighbor = true;
                    }
                });
                return hasFreeNeighbor;
            });

            if (candidates.length > 0) {
                // Pick a random host room
                const hostCoord = candidates[Math.floor(Globals.random() * candidates.length)];
                const [hx, hy] = hostCoord.split(',').map(Number);

                // Find a free spot next to host
                const freeSpots = dirs.filter(d => !fullMapCoords.includes(`${hx + d.dx},${hy + d.dy}`));

                if (freeSpots.length > 0) {
                    const move = freeSpots[Math.floor(Globals.random() * freeSpots.length)];
                    const secretCoord = `${hx + move.dx},${hy + move.dy}`;

                    fullMapCoords.push(secretCoord);
                    log("Secret Room placed at:", secretCoord, "connected to", hostCoord);

                    // Mark it for later template assignment
                    Globals.secretRooms = Globals.secretRooms || {};
                    Globals.secretRooms[secretCoord] = templatePath;
                }
            }
        });
    }

    // A maze's path can be so tangled that its secret rooms don't fit beside it: draw another one
    const wanted = secretRoomTemplates.length + ['trophyRoom', 'homeRoom', 'matrixRoom'].filter(r => Globals.gameData.trophyRoom?.active && Globals.gameData[r]?.active).length;
    if (isMaze() && Object.keys(Globals.secretRooms).length < wanted && attempt < 20) return generateLevel(length, attempt + 1);

    // How far each room is from the start (in rooms), so harder rooms can sit deeper in the level
    const distances = roomDistances(fullMapCoords, dirs);
    const maxDistance = Math.max(1, ...Object.values(distances));
    // One ordinary room holds a mini boss (level JSON "miniBoss": { "room", "bosses": [...] }): the seed
    // picks which boss and which room, not right by the start
    const mini = Globals.gameData.miniBoss;
    const miniTmpl = mini?.bosses?.length && Object.values(Globals.roomTemplates).find(t => t._type === 'miniboss');
    const miniSpots = !miniTmpl ? [] : fullMapCoords.filter(c => c !== '0,0' && c !== upgradeCoord && c !== Globals.bossCoord && c !== shopCoord && !extraCoords[c] && !Globals.secretRooms[c]);
    const miniFar = miniSpots.filter(c => distances[c] > 1);
    const miniPool = miniFar.length ? miniFar : miniSpots;
    const miniCoord = miniPool.length ? miniPool[Math.floor(Globals.random() * miniPool.length)] : null;
    const miniBoss = miniCoord && mini.bosses[Math.floor(Globals.random() * mini.bosses.length)];

    // Puzzle rooms (level JSON "puzzleRooms": { "rooms": [paths], "chance": 0.5, "max": 2 }): a few ordinary
    // rooms on the way become puzzles, each a different one, never right by the start. Each one has its chance.
    const puzzleCoords = {};
    const pz = Globals.gameData.puzzleRooms;
    const puzzleTmpls = Object.values(Globals.roomTemplates).filter((t, i, all) => t._type === 'puzzle' && all.indexOf(t) === i);
    if (pz && puzzleTmpls.length) {
        const spots = fullMapCoords.filter(c => c !== '0,0' && c !== upgradeCoord && c !== Globals.bossCoord && c !== shopCoord && c !== miniCoord &&
            !extraCoords[c] && !Globals.secretRooms[c] && distances[c] > 1);
        const deck = [...puzzleTmpls];
        for (let i = 0; i < (pz.max ?? 1) && spots.length && deck.length; i++) {
            if (Globals.random() >= (forcePuzzles() ? 1 : pz.chance ?? 0.5)) continue; // (Debug: Puzzles can make it always)
            const spot = spots.splice(Math.floor(Globals.random() * spots.length), 1)[0];
            puzzleCoords[spot] = deck.splice(Math.floor(Globals.random() * deck.length), 1)[0];
            log('Puzzle room placed at:', spot, puzzleCoords[spot].name);
        }
    }

    const uses = new Map(); // template -> times used, so the same room doesn't keep repeating

    fullMapCoords.forEach(coord => {
        let template;
        if (coord === "0,0") {
            template = startTmpl;
        } else if (coord === upgradeCoord) {
            template = upgradeTmpl;
            log("Generating Upgrade Room at:", coord);
        } else if (coord === Globals.bossCoord) {
            template = bossTmpl;
        } else if (coord === miniCoord) {
            template = miniTmpl;
        } else if (puzzleCoords[coord]) {
            template = puzzleCoords[coord];
        } else if (coord === shopCoord) {
            template = shopTmpl;
            log("Generating Shop at:", coord);
        } else if (extraCoords[coord]) {
            template = extraCoords[coord];
        } else if (Globals.secretRooms && Globals.secretRooms[coord]) {
            // Secret Room Template
            const tmplPath = Globals.secretRooms[coord];
            // Try to find it in templates (assuming loaded by key)
            // Keys in roomTemplates are usually "json/rooms/..." or just "room_name" if legacy
            // The gameData.secretrooms has full path "/json/rooms/..."
            // We might need to strip leading slash or match strictly
            const cleanPath = tmplPath.startsWith('/') ? tmplPath.substring(1) : tmplPath;

            template = Globals.roomTemplates[cleanPath] || Globals.roomTemplates[tmplPath];
            if (!template) {
                // Try loose matching
                const key = Object.keys(Globals.roomTemplates).find(k => k.includes(cleanPath) || cleanPath.includes(k));
                if (key) template = Globals.roomTemplates[key];
            }
            if (!template) log("Missing Secret Template:", tmplPath);
        } else {
            const templates = Globals.roomTemplates;
            const keys = Object.keys(templates).sort().filter(k => {
                const tmpl = templates[k];
                // Exclude explicit Start/Boss/Shop/Secret templates
                if (tmpl === startTmpl) { log("Filter Skip:", k, "Matches Start"); return false; }
                if (tmpl === bossTmpl) { log("Filter Skip:", k, "Matches Boss"); return false; }
                if (tmpl === shopTmpl) { log("Filter Skip:", k, "Matches Shop"); return false; }
                if (upgradeTmpl && tmpl === upgradeTmpl) { log("Filter Skip:", k, "Matches Upgrade"); return false; }
                if (tmpl._type && tmpl._type !== 'normal') { log("Filter Skip:", k, "Non-Normal Type:", tmpl._type); return false; } // Strict: Only undefined or 'normal'
                return true;
            });

            if (keys.length > 0) {
                template = pickNormalTemplate(keys.map(k => templates[k]), distances[coord] / maxDistance, uses);
                if (!template) console.error(`CRITICAL: Template Selection Failed for ${coord}`, keys);
            } else {
                // No room pool for this level: use an empty room, never a copy of the start room
                template = makeEmptyRoom(startTmpl?.width, startTmpl?.height);
            }
        }

        // Check if template exists
        if (!template) {
            if (Globals.secretRooms && Globals.secretRooms[coord]) {
                console.error(`Missing SECRET template for coord: ${coord}. Path:`, Globals.secretRooms[coord]);
            } else {
                console.error(`Missing NORMAL template for coord: ${coord}.`);
            }
            console.warn("Available Templates Keys:", Object.keys(Globals.roomTemplates));
            template = { ...makeEmptyRoom(startTmpl?.width, startTmpl?.height), name: "Empty Error Room" };
        }

        // Deep copy template
        const roomInstance = JSON.parse(JSON.stringify(template));
        if (!roomInstance._type || roomInstance._type === 'normal') {
            applySizeVariant(roomInstance, template);
            applyLayout(roomInstance);
            // Hand-made grid rooms can be flipped either way, so the same room turns up in four forms
            if (roomInstance.mirror) mirrorRoom(roomInstance, Globals.random() < 0.5, Globals.random() < 0.5);
            if (isMaze()) roomInstance.name = `${roomInstance.name || ''} deja vu`.trim();
        }
        if (coord === miniCoord) {
            const boss = Globals.enemyTemplates[miniBoss] || {};
            roomInstance.name = boss.name || roomInstance.name;
            roomInstance.description = boss.description || roomInstance.description;
            roomInstance.enemies = [{ type: miniBoss, count: 1, moveType: { x: roomInstance.width / 2, y: roomInstance.height / 4 } }];
        }
        // Force Boss Flag on designate Boss Coord
        if (coord === Globals.bossCoord) {
            roomInstance.isBoss = true;
            roomInstance._type = 'boss';
        }
        if (Globals.secretRooms && Globals.secretRooms[coord]) {
            roomInstance.isSecret = true;
            // Specific Type Assignment
            if (coord === Globals.trophyCoord) {
                roomInstance._type = 'trophy';
            } else if (coord === Globals.homeCoord) {
                roomInstance._type = 'home';
            } else if (coord === Globals.matrixCoord) {
                roomInstance._type = 'matrix';
            } else {
                roomInstance._type = 'secret';
            }
        }

        Globals.levelMap[coord] = {
            roomData: roomInstance,
            // Start room is pre-cleared ONLY if it's NOT a boss room
            cleared: (coord === "0,0") && !roomInstance.isBoss
        };
    });

    // Hand out the level's room twists (the mini boss room never gets one)
    spreadModifiers(fullMapCoords.filter(c => c !== miniCoord && c !== "0,0" && !extraCoords[c]).map(c => Globals.levelMap[c]?.roomData));

    // 4. Pre-stitch doors between all adjacent rooms
    for (let coord in Globals.levelMap) {
        const [rx, ry] = coord.split(',').map(Number);
        const data = Globals.levelMap[coord].roomData;
        if (!data.doors) data.doors = {};

        dirs.forEach(d => {
            const neighborCoord = `${rx + d.dx},${ry + d.dy}`;
            if (Globals.levelMap[neighborCoord]) {
                // If neighbor exists, ensure door is active and unlocked
                if (!data.doors[d.name]) {
                    data.doors[d.name] = { active: 1, locked: 0 };
                } else {
                    // Always force active if neighbor exists
                    data.doors[d.name].active = 1;
                }

                // Open to start with. A room template's own lock is not kept: it only ever locked one side (the
                // room behind it was open from its other doors, even the start room), so a key door led to an
                // ordinary room you could walk into another way (Chris, 21 Dec). The locks that mean something
                // (the shop, secret rooms, the home and matrix doors) are set below, on both sides.
                data.doors[d.name].locked = 0;

                // FORCE UNLOCK AND ACTIVE on Golden Path (unless it's the shop?)
                // Actually Shop can be on Golden Path?
                // Logic says Shop is "not boss coord" and "not 0,0".
                // If Shop ends up on golden path (possible if Dead End logic fails or path has dead end?),
                // we still want to lock it.
                // Priority: Lock Shop > Golden Path Unlock?
                // Usually Golden Path should be openable.
                // If Shop is blocking Golden Path (unlikely if it's dead end), user must have key.
                // But generally Shop is a branch.
                if (Globals.goldenPath.includes(coord) && Globals.goldenPath.includes(neighborCoord)) {
                    data.doors[d.name].locked = 0;
                    data.doors[d.name].active = 1;
                }

                // SHOP LOCK LOGIC (Overrides Golden Path if conflict)
                if ((coord === shopCoord || neighborCoord === shopCoord) && shopCoord !== null) {
                    data.doors[d.name].locked = 1; // 1 = Key
                    data.doors[d.name].active = 1;
                }

                // SECRET / SPECIAL ROOM LOGIC
                // Prevent Boss Room or Upgrade Room from ever being hidden/secret
                let isTargetBossOrUpgrade = (neighborCoord === Globals.bossCoord || neighborCoord === upgradeCoord);

                // 1. Trophy Room Logic
                if (coord === Globals.trophyCoord) {
                    // Only allow connections to: Host, Home, Matrix
                    // Host connection is HIDDEN by default (unless revealed)
                    // Home/Matrix connections are VISIBLE but LOCKED with special keys
                    let allowed = false;
                    let hidden = true;
                    let locked = 0; // Default unlocked

                    // Connected to Host?
                    if (neighborCoord === Globals.homeCoord) {
                        allowed = true;
                        hidden = false;
                        locked = 2; // HOUSE KEY
                    } else if (neighborCoord === Globals.matrixCoord) {
                        allowed = true;
                        hidden = false;
                        locked = 3; // MATRIX KEY
                    } else {
                        // Must be the host (or a random neighbor we shouldn't connect to?)
                        // For now: Default secret behavior (Hidden)
                        allowed = true; // It's a secret door
                        hidden = !isTargetBossOrUpgrade; // Never hide Boss or Upgrade connection
                        locked = 0;
                    }

                    if (allowed) {
                        data.doors[d.name].locked = locked;
                        data.doors[d.name].active = 1;
                        data.doors[d.name].hidden = hidden;
                        data.doors[d.name].forcedOpen = (locked === 0 && !hidden); // Only force open if unlocked and visible? No, let keys handle it.
                    } else {
                        data.doors[d.name].active = 0; // Block random neighbors
                    }

                    // 2. Home / Matrix Logic
                } else if (coord === Globals.homeCoord || coord === Globals.matrixCoord) {
                    // STRICT: Only connect to Trophy Room
                    if (neighborCoord === Globals.trophyCoord) {
                        data.doors[d.name].locked = (coord === Globals.homeCoord) ? 2 : 3; // Lock from inside too? Or just open? 
                        // Usually keys unlock both sides. Let's keep it locked so they need key to exit too? 
                        // Or maybe just exit is free? "You can check out any time you like..."
                        // Let's make it symmetric for now.
                        data.doors[d.name].active = 1;
                        data.doors[d.name].hidden = false; // Always visible from inside
                    } else {
                        data.doors[d.name].active = 0; // Solid wall to everyone else
                    }

                    // 3. Standard Room connecting TO a Special Room
                } else if (neighborCoord === Globals.trophyCoord) {
                    // I am the Host (or random neighbor). Secret Door to Trophy.
                    data.doors[d.name].locked = 0; // Standard Secret Door (Unlocked but Hidden)
                    data.doors[d.name].active = 1;
                    data.doors[d.name].hidden = !isTargetBossOrUpgrade; // Protect Boss/Upgrade
                } else if (neighborCoord === Globals.homeCoord || neighborCoord === Globals.matrixCoord) {
                    // I am a random neighbor of Home/Matrix. I should NOT see a door and it cannot be bombed.
                    data.doors[d.name].active = 0;
                    data.doors[d.name].unbombable = true;

                    // 4. Generic Secret Room (Legacy)
                } else if ((Globals.secretRooms && Globals.secretRooms[coord])) {
                    // ... existing generic logic if needed ...
                    data.doors[d.name].locked = 0;
                    data.doors[d.name].active = 1;
                    data.doors[d.name].hidden = !isTargetBossOrUpgrade; // Protect Boss/Upgrade
                    data.doors[d.name].forcedOpen = true;
                } else if ((Globals.secretRooms && Globals.secretRooms[neighborCoord])) {
                    // Neighbor is generic secret
                    data.doors[d.name].locked = 1;
                    data.doors[d.name].active = 1;
                    data.doors[d.name].hidden = !isTargetBossOrUpgrade; // Protect Boss/Upgrade from being hidden
                }

                // Sync door coordinates if missing
                if (d.name === "top" || d.name === "bottom") {
                    if (data.doors[d.name].x === undefined) data.doors[d.name].x = (data.width || 800) / 2;
                } else {
                    if (data.doors[d.name].y === undefined) data.doors[d.name].y = (data.height || 600) / 2;
                }
            } else {
                // If no neighbor, ensure door is inactive (unless it's a boss room entry which we handle... logic omitted in concise version but kept implied)
                if (data.doors[d.name]) data.doors[d.name].active = 0;
            }
        });
    }

    if (Globals.gameData.noShortcuts) closeShortcuts(dirs);
    // Doors into the optional side rooms are marked, so you know what you are walking into
    Object.entries(extraCoords).forEach(([c, tmpl]) => {
        const [x, y] = c.split(',').map(Number);
        dirs.forEach(d => {
            const from = `${x - d.dx},${y - d.dy}`;
            const door = Globals.levelMap[from]?.roomData.doors?.[d.name];
            if (!door) return;
            if (from === extraHosts[c]) { door.leadsTo = tmpl._type; return; }
            // Not its way in: a wall on both sides
            door.active = 0;
            door.unbombable = true;
            const back = Globals.levelMap[c].roomData.doors?.[d.opposite];
            if (back) { back.active = 0; back.unbombable = true; }
        });
    });
    if (isMaze()) closeLoops(dirs);

    log("Level Generated upfront with", Object.keys(Globals.levelMap).length, "rooms.");
    log("Golden Path:", Globals.goldenPath);
}
