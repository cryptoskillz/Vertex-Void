// Transformer.js - Bosses built from parts. Enemy JSON:
//   "indestructible": true, "limbs": [{ "part": "head"|"arm"|"leg", "x", "y", ...any enemy fields }]
// Each limb is an enemy of its own (x/y from the body). The body can't be hurt until every limb has been
// shot off. Arms shoot, legs carry it. With no limbs left it transforms and charges at you.
import { Globals } from './Globals.js';
import { BOUNDARY } from './Constants.js';
import { log, showBanner } from './Utils.js';
import { SFX } from './Audio.js';
import { growRing } from './Bosses.js';

const WINDUP = 700, DASH = 650, REST = 1600, DASH_SPEED = 8; // ms, ms, ms, px per frame

export const limbsOf = core => Globals.enemies.filter(e => e.partOf && e.partOf === core.partsId && !e.isDead);

// Give newly spawned bodies their limbs
export function assemble(list) {
    const limbs = [];
    list.filter(en => en.ring && !en.limbs).forEach(growRing);
    list.filter(en => en.limbs && !en.partsId).forEach(core => {
        core.partsId = Math.random().toString(36).slice(2);
        core.walkSpeed = core.speed;
        core.limbs.forEach((cfg, slot) => {
            const limb = {
                type: 'limb', size: 22, damage: core.damage, color: core.color, solid: false, speed: 0,
                ...JSON.parse(JSON.stringify(cfg)),
                offX: cfg.x, offY: cfg.y, x: core.x + cfg.x, y: core.y + cfg.y,
                partOf: core.partsId, slot, isMinion: true, moveType: 'static', lore: {},
                frozen: core.frozen, freezeEnd: core.freezeEnd, invulnerable: core.invulnerable,
            };
            limb.hp = (limb.hp || 10) * (core.limbHpScale || 1);
            limb.maxHp = limb.hp;
            limb.baseStats = { speed: 0, hp: limb.hp, damage: limb.damage, color: limb.color, size: limb.size };
            limbs.push(limb);
        });
    });
    Globals.enemies.push(...limbs);
    return limbs;
}

function transform(core, now) {
    log(`${core.name} transforms`);
    core.indestructible = false;
    core.color = core.transformColor || '#e74c3c';
    core.shape = core.transformShape || 'diamond';
    if (core.baseStats) Object.assign(core.baseStats, { color: core.color });
    core.charge = { step: 'rest', until: now + REST };
    core.invulnerable = false;
    showBanner('TRANSFORM');
    SFX.scream();
    Globals.screenShake.power = 20;
    Globals.screenShake.endAt = now + 500;
}

// Walk after the player, stop, then charge in a straight line
function updateCharge(core, now) {
    const c = core.charge;
    if (core.frozen) { c.until += 1000 / 60; return; }
    if (now >= c.until) {
        if (c.step === 'rest') Object.assign(c, { step: 'windup', until: now + WINDUP });
        else if (c.step === 'windup') {
            const a = Math.atan2(Globals.player.y - core.y, Globals.player.x - core.x);
            Object.assign(c, { step: 'dash', until: now + DASH, vx: Math.cos(a) * DASH_SPEED, vy: Math.sin(a) * DASH_SPEED });
        } else Object.assign(c, { step: 'rest', until: now + REST });
    }
    core.speed = c.step === 'rest' ? core.walkSpeed * 2 : 0;
    if (c.step === 'windup') core.hitTimer = Math.floor(now / 80) % 2 ? 1 : 0; // flashes before it goes
    if (c.step === 'dash') {
        const r = core.size;
        core.x = Math.max(BOUNDARY + r, Math.min(Globals.canvas.width - BOUNDARY - r, core.x + c.vx));
        core.y = Math.max(BOUNDARY + r, Math.min(Globals.canvas.height - BOUNDARY - r, core.y + c.vy));
    }
}

// Each frame, after the enemies have moved
export function updateTransformers(now = Date.now()) {
    Globals.enemies.filter(en => en.partsId && en.limbs && !en.moves && (en.indestructible || en.charge) && !en.isDead).forEach(core => {
        if (core.charge) { updateCharge(core, now); return; }
        const limbs = limbsOf(core);
        if (!limbs.length) { transform(core, now); return; }
        const legs = limbs.filter(l => l.part === 'leg').length;
        core.speed = core.walkSpeed * (0.4 + 0.3 * legs);
        limbs.forEach((l, i) => {
            const swing = core.frozen || l.part === 'head' ? 0 : Math.sin(now / 180 + i * Math.PI) * 8;
            l.x = core.x + l.offX;
            l.y = core.y + l.offY + swing;
        });
    });
}
