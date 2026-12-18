// Permanence.js - Permanence Mode: unlocked by finishing the game, switched on and off on the welcome screen.
// While it is on every enemy is tougher (game.json "permanenceMode"), and the upgrade room also sells gun
// modifiers for red shards. Once bought, they are on every gun you hold for as long as the mode is on.
import { Globals } from './Globals.js';
import { Save, KEYS, getUnlockedIds, getUpgrades } from './Storage.js';

export const permanenceUnlocked = () => getUnlockedIds().some(id => id.split('/').pop() === 'permanence');
export const permanenceOn = () => permanenceUnlocked() && Save.str(KEYS.PERMANENCE) === 'true';

export function togglePermanence() {
    if (!permanenceUnlocked()) return;
    Save.set(KEYS.PERMANENCE, !permanenceOn());
}

// Newly spawned enemies
export function toughen(list) {
    if (!permanenceOn()) return;
    const { hp = 1.5, damage = 1.5, speed = 1.15 } = Globals.gameData.permanenceMode || {};
    list.forEach(en => {
        if (en.permanence || en.type === 'ghost' || en.isStatDisplay || en.spawner) return;
        en.permanence = true;
        if (en.indestructible || en.limbs || en.ring) en.limbHpScale = hp;
        [en, en.baseStats].filter(Boolean).forEach(s => {
            if (s.hp) s.hp *= hp;
            if (s.damage) s.damage *= damage;
            if (s.speed) s.speed *= speed;
        });
        en.maxHp = en.hp;
    });
}

// --- Gun modifiers bought for good ("homing", "Explode.active", ...) ---
export const ownsGunUpgrade = attr => getUpgrades().some(u => u.type === 'gun' && u.attr === attr);

const spot = (bullet, attr, make) => {
    const parts = attr.split('.'), last = parts.pop();
    let o = bullet;
    for (const p of parts) o = o?.[p] ?? (make && o ? (o[p] = {}) : undefined);
    return o ? [o, last] : null;
};

// Put them on a gun. The gun remembers which ones weren't its own, so they can come off again.
export function addGunUpgrades(gun) {
    if (!permanenceOn() || !gun?.Bullet || gun.Bullet.NoBullets) return gun;
    getUpgrades().filter(u => u.type === 'gun').forEach(u => {
        const [o, key] = spot(gun.Bullet, u.attr, true);
        if (o[key]) return;
        o[key] = true;
        (gun.permanence ||= []).push(u.attr);
    });
    return gun;
}

// For saving: the gun as it would be without them
export function withoutGunUpgrades(gun) {
    (gun?.permanence || []).forEach(attr => {
        const found = spot(gun.Bullet, attr);
        if (found) found[0][found[1]] = false;
    });
    if (gun) delete gun.permanence;
    return gun;
}
