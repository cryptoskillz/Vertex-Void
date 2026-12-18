// Trophy room: which species exist, which the player has collected, and where each one stands.
// Kills are stored in Globals.killStatsTotal.combos under "<type>_<variant>_<shape>" (see UI.js trackEnemyKill).
import { Globals } from './Globals.js';

export const inTrophyRoom = () => Globals.roomData?.type === 'trophy' || Globals.roomData?._type === 'trophy';

const DEFAULT_VARIANTS = ['speedy', 'small', 'large', 'massive', 'mega', 'gunner', 'turret', 'medium'];
const DEFAULT_SHAPES = ['circle', 'square', 'triangle', 'hexagon', 'diamond', 'star'];

// Older saves stored gunner and turret kills without the enemy they were on. In the rooms, gunners
// are grunts and turrets are tanks, so old keys are credited to those.
const LEGACY_VARIANT_OWNER = { gunner: 'grunt', turret: 'tank' };

function enemyConfig() {
    const config = Globals.gameData?.enemyConfig || {};
    return {
        variants: config.variants || DEFAULT_VARIANTS,
        shapes: config.shapes || DEFAULT_SHAPES,
        colors: config.colors || [],
    };
}

// "medium" has no stats, and enemies spawned without a variant are recorded as "normal": the same look
export function normalVariant(variant) {
    return (!variant || variant === 'normal') ? 'medium' : variant;
}

// The cap shown as "Kills: N / cap"
export function maxKillsFor(kind) {
    const mkc = Globals.gameData?.maxKillCount ?? Globals.gameData?.enemyConfig?.maxKillCount;
    if (typeof mkc === 'number') return mkc;
    const caps = { normal: 1000, boss: 100, 'mini boss': 100, ghost: 1, ...(mkc || {}) };
    return caps[kind] ?? caps.normal;
}

// Every species that can be collected, in display order: each normal enemy in every variant and
// shape, then each boss and the ghost once (they have a fixed look)
export function buildTrophyCatalog(templates = Globals.enemyTemplates || {}) {
    const { variants, shapes } = enemyConfig();
    const normals = [];
    const specials = [];
    Object.keys(templates).sort().forEach(key => {
        const t = templates[key] || {};
        if (t.spawner) return; // a spawn pad isn't a creature
        if (t.special) {
            const kind = t.type === 'ghost' ? 'ghost' : t.type === 'miniboss' ? 'mini boss' : 'boss';
            specials.push({ id: key, templateKey: key, kind, name: t.name || t.displayName || key, variant: null, shape: t.shape || 'circle' });
            return;
        }
        const type = t.type || key;
        variants.forEach(variant => shapes.forEach(shape => {
            normals.push({ id: `${type}_${variant}_${shape}`, templateKey: key, kind: 'normal', name: key, type, variant, shape });
        }));
    });
    // Bosses before the ghost
    specials.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'ghost' ? 1 : -1));
    return [...normals, ...specials];
}

// Which catalog species a stored kill key belongs to (null if it isn't one)
export function speciesIdFor(comboKey, templates = Globals.enemyTemplates || {}) {
    const parts = String(comboKey).split('_');
    let type = parts[0];
    let variant = normalVariant(parts[1]);
    const shape = parts.slice(2).join('_') || 'circle';

    // Bosses are stored by their template key, the ghost by its type
    const special = templates[type];
    if (special && special.special) return type;
    const ghostKey = Object.keys(templates).find(k => templates[k]?.special && templates[k]?.type === type);
    if (ghostKey) return ghostKey;

    // Old gunner/turret keys: "gunner_gunner_square" -> the grunt's type
    if (LEGACY_VARIANT_OWNER[type]) {
        const owner = templates[LEGACY_VARIANT_OWNER[type]];
        if (owner) { variant = type; type = owner.type || LEGACY_VARIANT_OWNER[type]; }
    }
    // A template key in place of its type ("grunt" for "grunt circle")
    if (templates[type] && !templates[type].special && templates[type].type) type = templates[type].type;
    return `${type}_${variant}_${shape}`;
}

// The collection: every catalog species the player has killed, with its kill count
export function trophyCollection(combos = Globals.killStatsTotal?.combos || {}, templates = Globals.enemyTemplates || {}) {
    const catalog = buildTrophyCatalog(templates);
    const byId = new Map(catalog.map(s => [s.id, s]));
    const kills = new Map();
    Object.entries(combos).forEach(([key, n]) => {
        const id = speciesIdFor(key, templates);
        if (!byId.has(id)) return;
        kills.set(id, (kills.get(id) || 0) + (Number(n) || 0));
    });
    const collected = catalog.filter(s => kills.get(s.id) > 0).map(s => ({ ...s, kills: kills.get(s.id) }));
    return { total: catalog.length, killed: collected.length, collected };
}

// The ghost's Wanted poster hangs in the middle of the room until the ghost has been killed
export function wantedPosterShown() {
    const types = Globals.killStatsTotal?.types || {};
    return ((types.ghost || 0) + (types.ghost_trophy || 0)) === 0;
}
export const POSTER_HALF = { w: 95, h: 115 };

// Grid cells for `count` trophies inside the room, below the collection header, leaving
// the poster clear. Returns { cells: [{x, y}], cellW, cellH }.
export function layoutTrophyGrid(count, w, h, { top = 120, margin = 40, avoidPoster = false } = {}) {
    const area = { x0: margin, y0: top, x1: w - margin, y1: h - margin };
    const aw = area.x1 - area.x0;
    const ah = area.y1 - area.y0;
    const blocked = (cx, cy, cw, ch) => avoidPoster
        && Math.abs(cx - w / 2) < POSTER_HALF.w + cw / 2
        && Math.abs(cy - h / 2) < POSTER_HALF.h + ch / 2;

    // Try grids from coarse to fine until enough cells are free, keeping cells roughly 4:3
    for (let cols = 1; cols <= 40; cols++) {
        const cellW = aw / cols;
        const rows = Math.max(1, Math.floor(ah / (cellW * 0.75)));
        const cellH = ah / rows;
        const cells = [];
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const x = area.x0 + cellW * (c + 0.5);
                const y = area.y0 + cellH * (r + 0.5);
                if (!blocked(x, y, cellW, cellH)) cells.push({ x, y });
            }
        }
        if (cells.length >= count) return { cells: cells.slice(0, count), cellW, cellH };
    }
    return { cells: [], cellW: 0, cellH: 0 };
}
