// Weapons.js - Weapons: firing, bullets, reloading, bullet shards and drawing bullets.
// Moved out of Entities.js unchanged (Dec 2026).
import { drawSides } from './Glasses.js';
import { shotVector } from './RoomModifiers.js';
import { windDrift, wrapBullet, growth, roomBounds, isMirroring } from './ModifierEffects.js';
import { modifierDoes } from './RoomModifiers.js';
import { Globals } from './Globals.js';
import { log } from './Utils.js';
import { SFX } from './Audio.js';
import { emit, EVENTS } from './Events.js';
import { takeDamage } from './Entities.js';
import { bulletHitsObstacle } from './Obstacles.js';

// Curve: the gun's "curve" times this is the bend per frame (radians); no bullet bends more than CURVE_MAX
const CURVE_RATE = 0.2;
const CURVE_MAX = Math.PI / 2;

// Global Helper for spawning bullets (Player OR Enemy)
export function spawnBullet(x, y, vx, vy, weaponSource, ownerType = "player", owner = null) {
    const bulletConfig = weaponSource.Bullet || {};

    // Determine shape
    let bulletShape = bulletConfig.geometry?.shape || "circle";
    if (bulletShape === 'random' && bulletConfig.geometry?.shapes?.length > 0) {
        const possibleShapes = bulletConfig.geometry.shapes;
        bulletShape = possibleShapes[Math.floor(Math.random() * possibleShapes.length)];
    }

    const b = {
        x: x,
        y: y,
        vx: vx,
        vy: vy,
        // Rooms grew to 1280x720 (Viewport.js), so every shot reaches a little further (game.json "bulletRangeScale")
        life: Math.round((bulletConfig.range || 60) * (Globals.gameData?.bulletRangeScale ?? 1)),
        damage: bulletConfig.bubbles ? 0 : (bulletConfig.damage || 1), // (the pacifier's bubbles: nothing)
        size: (bulletConfig.size || 5) * (ownerType === 'player' ? growth() : 1), // a large room: your shots grow with you
        curve: bulletConfig.curve || 0,
        homing: bulletConfig.homing,
        canDamagePlayer: bulletConfig.canDamagePlayer !== undefined ? bulletConfig.canDamagePlayer : (ownerType === 'enemy'),
        passThroughPlayer: ownerType === 'player' && !!bulletConfig.passThroughPlayer, // your own bullets go through you
        hasLeftPlayer: ownerType === 'enemy',
        shape: bulletShape,
        animated: bulletConfig.geometry?.animated || false,
        animated: bulletConfig.geometry?.animated || false,
        animated: bulletConfig.geometry?.animated || false,
        filled: bulletConfig.geometry?.filled === 'random' ? (Math.random() < 0.5) : (bulletConfig.geometry?.filled !== undefined ? bulletConfig.geometry.filled : true),
        colour: null, // Placeholder, calculated below
        spinAngle: 0,
        hitEnemies: [],
        ownerType: ownerType, // 'player' or 'enemy'
        wallBounce: ownerType === 'enemy' && !!bulletConfig.wallBounce, // an enemy gun's own (yours is read from your gun)
        speed: Math.hypot(vx, vy), // Store initial speed for homing reliability
        createdAt: Date.now(),
        bubbles: ownerType === 'player' && !!bulletConfig.bubbles // the pacifier: they pop on whatever they touch
    };
    if (b.bubbles) emit(EVENTS.PACIFIER_FIRED, {}); // (the Keeper laughs, once)

    // Calculate Color based on Rarity (if not overridden)
    let bColor = bulletConfig.colour;
    if (!bColor) {
        const rarity = (weaponSource && weaponSource.rarity) ? weaponSource.rarity.toLowerCase() : 'common';
        if (rarity === 'common') bColor = 'yellow';
        else if (rarity === 'uncommon') bColor = '#2ecc71'; // Green
        else if (rarity === 'rare') bColor = '#e74c3c'; // Red
        else if (rarity === 'legendary') {
            bColor = 'yellow'; // Base color
            b.sparkly = true; // Flag for particle effect
        } else {
            bColor = 'yellow';
        }
    }
    b.colour = bColor;

    if (ownerType === 'enemy') {
        b.hasLeftPlayer = true; // No safety buffer needed for player
        // Optional: Safety buffer for the enemy who shot it?
    }

    if (ownerType === 'player') {
        Globals.bulletsInRoom++;
    }

    Globals.bullets.push(b);
    return b;
}

// A copycat room: your mirror copy fires whatever you just fired, turned round through the middle of the room
// (a half turn, so a curving shot still curves the same way for it)
export function fireBullet(direction, speed, vx, vy, angle) {
    const before = Globals.bullets.length;
    fireOwn(direction, speed, vx, vy, angle);
    if (!isMirroring() || !modifierDoes('copycat')) return;
    const W = Globals.canvas.width, H = Globals.canvas.height;
    Globals.bullets.slice(before).filter(b => b.ownerType === 'player' && !b.copied).forEach(b => {
        Globals.bullets.push({ ...b, hitEnemies: [], copied: true, x: W - b.x, y: H - b.y, vx: -b.vx, vy: -b.vy, spinAngle: (b.spinAngle || 0) + Math.PI });
    });
}

function fireOwn(direction, speed, vx, vy, angle) {
    // 1. Safety check / No Bullets Mode
    if (Globals.gun.Bullet?.NoBullets) {
        const now = Date.now();
        if (now - (Globals.player.lastClick || 0) > 200) {
            SFX.click();
            Globals.player.lastClick = now;
        }
        return;
    }

    // Ammo Check
    if (Globals.gun.Bullet?.ammo?.active) {
        if (Globals.player.reloading) return;
        if (Globals.player.ammo <= 0) {
            if (Globals.player.ammoMode === 'finite') return;
            if (Globals.player.ammoMode === 'reload' && Globals.player.reserveAmmo <= 0) return;
            reloadWeapon();
            return;
        }
        Globals.player.ammo--;
        if (Globals.player.ammo <= 0) {
            if (Globals.player.reserveAmmo > 0 || Globals.player.ammoMode === 'recharge') {
                reloadWeapon();
            }
        }
    }

    // --- REFACTORED FIRING LOGIC (Legacy Port) ---
    const bulletConf = Globals.gun.Bullet || {};
    log("FireBullet", { name: Globals.gun.name, reverse: bulletConf.reverseFire, number: bulletConf.number, spread: bulletConf.spreadRate });

    const count = bulletConf.number || 1;
    const spreadRate = bulletConf.spreadRate || 0.2;
    // logic.js used: (gun.Bullet?.spreadRate || 0.2)
    // If user has 1 in JSON, logic.js used 1 radian (~57deg). 
    // If user intended 1 degree, they should have put ~0.017. 
    // I will use raw value to match logic.js exactly.

    // 1. Determine Center Angle
    let centerAngle = 0;
    if (direction === 0) { // Mouse
        centerAngle = Math.atan2(vy, vx);
    } else if (direction === 1) centerAngle = -Math.PI / 2; // North
    else if (direction === 2) centerAngle = 0;             // East
    else if (direction === 3) centerAngle = Math.PI / 2;   // South
    else if (direction === 4) centerAngle = Math.PI;       // West

    // 2. Loop & Fire
    for (let i = 0; i < count; i++) {
        // Calculate Angle (Legacy Formula)
        // logic.js: let fanAngle = centerAngle + (count > 1 ? (i - (count - 1) / 2) * spreadRate : 0);
        let fanAngle = centerAngle + (count > 1 ? (i - (count - 1) / 2) * spreadRate : 0);

        const bSpeed = bulletConf.speed || 7;
        const bvx = Math.cos(fanAngle) * bSpeed;
        const bvy = Math.sin(fanAngle) * bSpeed;

        // Spawn calc
        const barrelLength = Globals.player.size + 10;
        const startX = Globals.player.x + bvx * (barrelLength / bSpeed);
        const startY = Globals.player.y + bvy * (barrelLength / bSpeed);

        spawnBullet(startX, startY, bvx, bvy, Globals.gun, "player");

        // 3. Reverse Fire (Per Bullet)
        if (bulletConf.reverseFire) {
            log("Attempting Reverse Fire...");
            const revAngle = fanAngle + Math.PI;
            const rvx = Math.cos(revAngle) * bSpeed;
            const rvy = Math.sin(revAngle) * bSpeed;
            const rStartX = Globals.player.x + rvx * (barrelLength / bSpeed);
            const rStartY = Globals.player.y + rvy * (barrelLength / bSpeed);
            spawnBullet(rStartX, rStartY, rvx, rvy, Globals.gun, "player");
            log("Spawned Reverse Bullet");
        }
    }

    // 4. Multi-Directional (If active, fire cardinal/360 IN ADDITION to primary?)
    // In logic.js, this was inside the loop? No, in logic.js 3266 it was separate.
    // In logic.js 4363 (updateShooting), it called fireBullet(0...).
    // Inside fireBullet(0) (line 3304 logic.js), it checked multiDirectional.
    // So YES, for EVERY shot in the shotgun spread, it triggers Multi-Directional?
    // THAT seems like a lot of bullets. 
    // If count=3, it runs 3 times.
    // If inside that logic, it checks multiDirectional...
    // WAIT. logic.js `fireBullet` (3266) takes `direction`.
    // `updateShooting` calls `fireBullet(0, ...)` loops `count` times.
    // `fireBullet` at 3266 checks `direction === 0`.
    // So YES, it triggers multi-directional logic `count` times.
    // I will replicate this "flaw/feature" to ensure exact parity.

    if (bulletConf.multiDirectional?.active) {
        // Handle Multi-Directional (Runs ONCE per fire call in my refactor? 
        // No, I should run it `count` times if I want exact parity, 
        // BUT `Entities.js` `fireBullet` is called ONCE per click/key press with `count` handled inside.
        // So I should run it ONCE here, unless the user WANTS 3x 360 bursts.
        // logic.js called `fireBullet` `count` times.
        // My `fireBullet` handles `count`. 
        // So I should run it ONCE here.

        const md = bulletConf.multiDirectional;
        const spawn = (dx, dy) => {
            const barrelLength = Globals.player.size + 10;
            // Normalize direction to get Unit Vector, then scale by barrelLength
            const len = Math.hypot(dx, dy);
            // Avoid divide by zero
            const udx = len > 0 ? (dx / len) : 0;
            const udy = len > 0 ? (dy / len) : 0;

            const startX = Globals.player.x + udx * barrelLength;
            const startY = Globals.player.y + udy * barrelLength;

            spawnBullet(startX, startY, dx, dy, Globals.gun, "player");
        };

        if (md.fireNorth) spawn(0, -speed);
        if (md.fireEast) spawn(speed, 0);
        if (md.fireSouth) spawn(0, speed);
        if (md.fireWest) spawn(-speed, 0);
        if (md.fire360) {
            const step = 18; // Changed from 20 to 18 to ensure 90/270 (North/South) are hit (360/18 = 20 bullets)
            for (let d = 0; d < 360; d += step) {
                const rad = d * (Math.PI / 180);
                spawn(Math.cos(rad) * speed, Math.sin(rad) * speed);
            }
        }
    }





    // --- RECOIL ---
    const recoil = Globals.gun.Bullet?.recoil || 0;
    if (recoil > 0) {
        if (direction === 0) {
            // Mouse aiming - approximate recoil? Or just skip? 
            // For now, let's skip mouse recoil or calculate reverse vector
            const len = Math.hypot(vx, vy);
            if (len > 0) {
                Globals.player.x -= (vx / len) * recoil;
                Globals.player.y -= (vy / len) * recoil;
            }
        } else if (direction === 1) { // North
            Globals.player.y += recoil;
        } else if (direction === 2) { // East
            Globals.player.x -= recoil;
        } else if (direction === 3) { // South
            Globals.player.y -= recoil;
        } else if (direction === 4) { // West
            Globals.player.x += recoil;
        }

        // Wall collision check for player after recoil
        if (Globals.player.x < 50) Globals.player.x = 50;
        if (Globals.player.x > Globals.canvas.width - 50) Globals.player.x = Globals.canvas.width - 50;
        if (Globals.player.y < 50) Globals.player.y = 50;
        if (Globals.player.y > Globals.canvas.height - 50) Globals.player.y = Globals.canvas.height - 50;
    }
}

export function reloadWeapon() {
    if (Globals.player.reloading) return;
    if (Globals.player.ammoMode === 'finite') return; // No reload for finite mode

    Globals.player.reloading = true;
    Globals.player.reloadStart = Date.now();
    Globals.player.reloadDuration = Globals.player.reloadTime || 1000;

    log("Reloading...");
    // Optional: Add sound here
    // SFX.reload(); 
}

export function updateBulletsAndShards(aliveEnemies) {
    // Remove deleted bullets
    Globals.bullets = Globals.bullets.filter(b => !b.markedForDeletion);

    Globals.bullets.forEach((b, i) => {

        // --- PLAYER COLLISION (Friendly Fire) ---
        const distToPlayer = Math.hypot(Globals.player.x - b.x, b.y - Globals.player.y);
        const collisionThreshold = Globals.player.size + b.size;

        if (b.passThroughPlayer) {
            // Your own bullets ignore you completely (no push, not eaten, no damage)
        } else if (!b.hasLeftPlayer) {
            // Check if it has exited the player for the first time
            if (distToPlayer > collisionThreshold) {
                b.hasLeftPlayer = true;
            }
        } else {
            // Only check collision if it has safely left the player once
            if (distToPlayer < collisionThreshold) {
                // Debug Log
                if (b.canDamagePlayer) log("Bullet hitting player! Damage:", b.damage, "canDamagePlayer:", b.canDamagePlayer);

                // Hit Player
                if (b.canDamagePlayer) {
                    if (!Globals.player.invuln && Date.now() > (Globals.player.invulnUntil || 0)) {
                        takeDamage(b.damage || 1);
                        // Remove bullet
                        Globals.bullets.splice(i, 1);
                        return;
                    }
                } else {
                    // Harmless collision - Eat bullet and Push Player
                    // "Prolonged push that eats the bullet"

                    // Safety: Wait before eating (100ms)
                    if (Date.now() - (b.createdAt || 0) < 100) return;

                    // Init velocity if missing
                    if (typeof Globals.player.vx === 'undefined') Globals.player.vx = 0;
                    if (typeof Globals.player.vy === 'undefined') Globals.player.vy = 0;

                    // Transfer momentum (Push Strength)
                    const pushFactor = 0.5;
                    Globals.player.vx += b.vx * pushFactor;
                    Globals.player.vy += b.vy * pushFactor;

                    Globals.bullets.splice(i, 1);
                    return;
                }
            }
        }

        // --- HOMING LOGIC ---
        // An enemy's homing shot turns towards you, gently enough to dodge
        if (b.homing && b.ownerType === 'enemy') {
            const a = Math.atan2(Globals.player.y - b.y, Globals.player.x - b.x), speed = b.speed || 5;
            b.vx += Math.cos(a) * 0.15; b.vy += Math.sin(a) * 0.15;
            const mag = Math.hypot(b.vx, b.vy) || 1;
            b.vx = b.vx / mag * speed; b.vy = b.vy / mag * speed;
        } else if (b.homing && aliveEnemies && aliveEnemies.length > 0) {
            // Filter valid targets (excluding stealth)
            const targets = aliveEnemies.filter(en => !en.stealth);

            if (targets.length > 0) {
                // Find closest enemy
                let closest = targets[0];
                let minDist = Infinity;
                targets.forEach(en => {
                    const d = Math.hypot(b.x - en.x, b.y - en.y);
                    if (d < minDist) { minDist = d; closest = en; }
                });

                // Rotate velocity towards target
                const targetAngle = Math.atan2(closest.y - b.y, closest.x - b.x);

                // Steer towards target
                // 0.1 steer strength is standard, 0.5 is very strong
                // logic.js used complex turn rate. 
                // Simple vector addition:
                const steerStr = 0.5; // Strong homing
                b.vx += Math.cos(targetAngle) * steerStr;
                b.vy += Math.sin(targetAngle) * steerStr;

                // Normalize to bullet's INTRINSIC speed (fixed on spawn)
                const speed = b.speed || 5;
                const currMag = Math.hypot(b.vx, b.vy);
                if (currMag > 0) {
                    b.vx = (b.vx / currMag) * speed;
                    b.vy = (b.vy / currMag) * speed;
                }
            } else {
                // No valid targets? Behave like normal bullet (or curve if set)
                // Fallthrough to curve check below if we want strict behavior, 
                // but usually homing bullets just go straight if no target.
            }

        } else if (b.curve) {
            // --- GENERIC CURVE ---
            // A gentle bend that stops at a quarter turn, so a curving bullet never loops back
            // round to you, and more range always means it reaches further
            const turned = b.turned || 0;
            const step = Math.sign(b.curve) * Math.min(Math.abs(b.curve) * CURVE_RATE, CURVE_MAX - Math.abs(turned));
            b.turned = turned + step;
            const currentAngle = Math.atan2(b.vy, b.vx);
            const newAngle = currentAngle + step;
            const speed = Math.hypot(b.vx, b.vy);
            b.vx = Math.cos(newAngle) * speed;
            b.vy = Math.sin(newAngle) * speed;
        }

        b.x += b.vx;
        b.y += b.vy;
        // A wind room blows the bullets along too
        const [windX, windY] = windDrift();
        b.x += windX;
        b.y += windY;

        if (b.animated) {
            if (b.spinAngle === undefined) b.spinAngle = 0;
            b.spinAngle += 0.2;
        }

        // --- PARTICLES ---
        // --- PARTICLES ---
        // --- PARTICLES ---
        if (Globals.gun.Bullet?.particles?.active && Math.random() < (Globals.gun.Bullet.particles.frequency || 0.5)) {
            Globals.particles.push({
                x: b.x,
                y: b.y,
                life: 1.0,
                maxLife: Globals.gun.Bullet.particles.life || 0.5,
                size: (b.size || 5) * (Globals.gun.Bullet.particles.sizeMult || 0.5),
                color: b.colour || "yellow"
            });
        }

        // --- WALL COLLISION ---
        // (the room as big as it is now: walls closing in, or a squeeze, stop shots too)
        const edge = roomBounds();
        if (b.x < edge.l || b.x > edge.r || b.y < edge.t || b.y > edge.b) {
            if (b.ownerType !== 'enemy' && Globals.gun.Bullet?.wallWrap && wrapBullet(b)) {
                // The Wall Wrap upgrade: your shot goes out through the wall and comes back in on the other side, once
            } else if ((b.ownerType !== 'enemy' && Globals.gun.Bullet?.wallBounce) || b.wallBounce) { // your upgrade, or an enemy gun that has its own
                if (b.x < edge.l || b.x > edge.r) b.vx *= -1;
                if (b.y < edge.t || b.y > edge.b) b.vy *= -1;
                b.x = Math.max(edge.l, Math.min(edge.r, b.x)); b.y = Math.max(edge.t, Math.min(edge.b, b.y)); // (back inside, if a wall moved past it)
            } else {
                // Check for wallExplode OR general explode on impact if not a shard
                if (b.ownerType !== 'enemy' && Globals.gun.Bullet?.Explode?.active && !b.isShard) {
                    if (Globals.gun.Bullet.Explode.wallExplode) spawnBulletShards(b); // Can count as hit? Maybe.
                    // If it explodes, maybe NOT a miss? But usually wall hit = miss.
                }
                if (!b.isShard && b.ownerType !== 'enemy' && !b.hasHit) {
                    Globals.perfectStreak = 0; // Missed Shot (Hit Wall)
                    Globals.shooterStreak = 0; // Shooter Reset
                }
                Globals.bullets.splice(i, 1);
                return; // Use return to skip further processing for this bullet
            }
        }

        // --- Room obstacles (walls, crates) ---
        const bounces = (b.ownerType !== 'enemy' && !!Globals.gun.Bullet?.wallBounce) || !!b.wallBounce;
        const hitObstacle = bulletHitsObstacle(b, bounces);
        if (hitObstacle === true) {
            if (Globals.gun.Bullet?.Explode?.active && Globals.gun.Bullet.Explode.wallExplode && !b.isShard && b.ownerType !== 'enemy') spawnBulletShards(b);
            if (!b.isShard && b.ownerType !== 'enemy' && !b.hasHit) {
                Globals.perfectStreak = 0; // Missed Shot (Hit an obstacle)
                Globals.shooterStreak = 0;
            }
            Globals.bullets.splice(i, 1);
            return;
        }

        // --- Bomb Collision (Shootable Bombs) ---
        let hitBomb = false;
        for (let j = 0; j < Globals.bombs.length; j++) {
            const bomb = Globals.bombs[j]; // Renamed 'b' to 'bomb' to avoid conflict with 'bullet'
            // Collision check for ANY bomb (solid or shootable)
            const distToBomb = Math.hypot(bomb.x - b.x, bomb.y - b.y);
            const collisionRadius = (bomb.baseR || 15) + b.size;

            if (distToBomb < collisionRadius && !bomb.exploding) {
                if (bomb.canShoot && !b.bubbles) { // (a bubble sets nothing off)
                    // Detonate
                    bomb.exploding = true;
                    if (b.ownerType !== 'enemy') bomb.setOff = true;
                    bomb.explosionStartAt = Date.now();
                    SFX.explode(0.3);
                    Globals.hitsInRoom++; // Count hit on bomb
                    Globals.bullets.splice(i, 1);
                    hitBomb = true;
                    break;
                } else if (bomb.solid) {
                    // Solid but not shootable = block bullet (destroy bullet)
                    // Optional: Spawn particles/sparks?
                    if (b.ownerType !== 'enemy' && !b.hasHit) {
                        Globals.perfectStreak = 0; // Missed (Hit Solid Bomb non-shootable)
                        Globals.shooterStreak = 0; // Shooter Reset
                    }
                    Globals.bullets.splice(i, 1);
                    hitBomb = true;
                    break;
                }
            }
        }
        if (hitBomb) return; // Use return to skip further processing for this bullet

        // --- Enemy Collision ---
        b.life--;
        if (b.life <= 0) {
            if (!b.isShard && b.ownerType !== 'enemy' && !b.hasHit) {
                Globals.perfectStreak = 0; // Missed Shot (Expired)
                Globals.shooterStreak = 0; // Shooter Reset
            }
            Globals.bullets.splice(i, 1);
        }
    });
}

// The action key with nothing to use (Entities.js updateUse): one shot the way you're facing (your last move,
// or up if you haven't moved). Same gun, fire rate and ammo as the arrows; they still aim as before.
export function fireFacing() {
    if (!Globals.gun?.Bullet || Globals.gun.Bullet.NoBullets) return false;
    // Never when there's something there to use: a chest (it listens for Space itself), a switch you're on, or
    // something on the floor at your feet (a shop item you couldn't pay for keeps the press)
    const p = Globals.player;
    if ((Globals.chests || []).some(c => c.state === 'closed' && Math.hypot(p.x - (c.x + c.width / 2), p.y - (c.y + c.height / 2)) < 120)) return false;
    if ((Globals.switches || []).some(sw => Math.hypot(p.x - sw.x, p.y - sw.y) < (sw.size || 30))) return false;
    if ((Globals.groundItems || []).some(i => Math.hypot(p.x - i.x, p.y - i.y) < (p.size || 20) + (i.size || 15) + 10)) return false;
    const fireDelay = (Globals.gun.Bullet.fireRate ?? 0.3) * 1000;
    if (Date.now() - (Globals.player.lastShot || 0) <= fireDelay) return false;
    let x = Globals.player.lastMoveX || 0, y = Globals.player.lastMoveY || 0;
    if (!x && !y) y = -1;
    const len = Math.hypot(x, y);
    x /= len; y /= len;
    const hasAmmo = !Globals.gun.Bullet.ammo?.active || (!Globals.player.reloading && Globals.player.ammo > 0);
    if (hasAmmo) SFX.shoot(0.05);
    const speed = Globals.gun.Bullet.speed || 7;
    Globals.player.lastShootX = x;
    Globals.player.lastShootY = y;
    fireBullet(0, speed, x * speed, y * speed, Globals.gun.frontLocked ? Math.atan2(y, x) : 0);
    Globals.player.lastShot = Date.now();
    return true;
}

export function updateShooting() {
    // --- 5. SHOOTING ---
    const shootingKeys = !Globals.gun.Bullet?.NoBullets && (Globals.keys['ArrowUp'] || Globals.keys['ArrowDown'] || Globals.keys['ArrowLeft'] || Globals.keys['ArrowRight']);
    if (shootingKeys) {

        // STATIONARY AIMING LOGIC
        // If not moving (no WASD), aim in the direction of the arrow key
        const isMoving = Globals.keys['KeyW'] || Globals.keys['KeyA'] || Globals.keys['KeyS'] || Globals.keys['KeyD'];
        if (!isMoving) {
            [Globals.player.lastMoveX, Globals.player.lastMoveY] = shotVector();
        }

        const fireDelay = (Globals.gun.Bullet?.fireRate ?? 0.3) * 1000;
        if (Date.now() - (Globals.player.lastShot || 0) > fireDelay) {
            // Check if we can play audio (have ammo and not reloading)
            const hasAmmo = !Globals.gun.Bullet?.ammo?.active || (!Globals.player.reloading && Globals.player.ammo > 0);
            if (hasAmmo && !Globals.gun.Bullet?.NoBullets) SFX.shoot(0.05);

            let centerAngle = 0;
            if (Globals.gun.frontLocked) {
                // If front locked, aim matches movement?
                // logic checks lastMoveY/X.
                centerAngle = Math.atan2(Globals.player.lastMoveY || 0, Globals.player.lastMoveX || 1);
                // We need to convert this angle to a Direction Code or pass it?
                // fireBullet doesn't support arbitrary angle unless direction=0 and we pass vx/vy matching that angle.
                const speed = Globals.gun.Bullet?.speed || 7;
                fireBullet(0, speed, Math.cos(centerAngle) * speed, Math.sin(centerAngle) * speed, centerAngle);
            }
            else {
                const [x, y] = shotVector();
                Globals.player.lastShootX = x;
                Globals.player.lastShootY = y;

                // Call unified logic (0: the direction is the vector)
                const speed = Globals.gun.Bullet?.speed || 7;
                fireBullet(0, speed, x * speed, y * speed, 0);
            }

            Globals.player.lastShot = Date.now();
        }
    }
}

// Add a bullet's shape, size s, to the current path
function bulletPath(b, s) {
    if (b.shape === 'triangle') { Globals.ctx.moveTo(s, 0); Globals.ctx.lineTo(-s, s); Globals.ctx.lineTo(-s, -s); Globals.ctx.closePath(); }
    else if (b.shape === 'square') Globals.ctx.rect(-s, -s, s * 2, s * 2);
    else if (b.shape === 'hexagon') {
        // 6 sides
        for (let i = 0; i < 6; i++) {
            const angle = i * Math.PI / 3;
            const hx = s * Math.cos(angle);
            const hy = s * Math.sin(angle);
            if (i === 0) Globals.ctx.moveTo(hx, hy);
            else Globals.ctx.lineTo(hx, hy);
        }
        Globals.ctx.closePath();
    }
    else if (b.shape === 'diamond') {
        // 4 points, rotated square
        Globals.ctx.moveTo(s, 0);
        Globals.ctx.lineTo(0, s);
        Globals.ctx.lineTo(-s, 0);
        Globals.ctx.lineTo(0, -s);
        Globals.ctx.closePath();
    }
    else if (['pentagon', 'heptagon', 'octagon', 'nonagon', 'decagon'].includes(b.shape)) {
        const sides = { pentagon: 5, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10 }[b.shape];
        for (let i = 0; i < sides; i++) {
            const angle = (i * 2 * Math.PI / sides) - Math.PI / 2; // Start at top
            const px = s * Math.cos(angle);
            const py = s * Math.sin(angle);
            if (i === 0) Globals.ctx.moveTo(px, py);
            else Globals.ctx.lineTo(px, py);
        }
        Globals.ctx.closePath();
    }
    else if (b.shape === 'parallelogram') {
        // Skewed Rectangle
        Globals.ctx.moveTo(-s, -s / 2);
        Globals.ctx.lineTo(s / 2, -s / 2);
        Globals.ctx.lineTo(s, s / 2);
        Globals.ctx.lineTo(-s / 2, s / 2);
        Globals.ctx.closePath();
    }
    else if (b.shape === 'trapezoid') {
        // Narrow top, wide bottom
        Globals.ctx.moveTo(-s / 2, -s / 2);
        Globals.ctx.lineTo(s / 2, -s / 2);
        Globals.ctx.lineTo(s, s / 2);
        Globals.ctx.lineTo(-s, s / 2);
        Globals.ctx.closePath();
    }
    else if (b.shape === 'kite') {
        // 4 points, long tail
        Globals.ctx.moveTo(0, -s);
        Globals.ctx.lineTo(s / 2, 0);
        Globals.ctx.lineTo(0, s * 1.5);
        Globals.ctx.lineTo(-s / 2, 0);
        Globals.ctx.closePath();
    }
    else if (b.shape === 'rhombus') {
        // Basically a diamond but maybe we just treat it same
        Globals.ctx.moveTo(0, -s);
        Globals.ctx.lineTo(s * 0.7, 0);
        Globals.ctx.lineTo(0, s);
        Globals.ctx.lineTo(-s * 0.7, 0);
        Globals.ctx.closePath();
    }
    else if (b.shape === 'star') {
        // 5 points
        const spikes = 5;
        const outerRadius = s;
        const innerRadius = s / 2;
        let rotAngle = Math.PI / 2 * 3;
        let cx = 0; let cy = 0;
        let step = Math.PI / spikes;

        Globals.ctx.moveTo(cx, cy - outerRadius);
        for (let i = 0; i < spikes; i++) {
            let x = cx + Math.cos(rotAngle) * outerRadius;
            let y = cy + Math.sin(rotAngle) * outerRadius;
            Globals.ctx.lineTo(x, y);
            rotAngle += step;

            x = cx + Math.cos(rotAngle) * innerRadius;
            y = cy + Math.sin(rotAngle) * innerRadius;
            Globals.ctx.lineTo(x, y);
            rotAngle += step;
        }
        Globals.ctx.lineTo(cx, cy - outerRadius);
        Globals.ctx.closePath();
    }
    else Globals.ctx.arc(0, 0, s, 0, Math.PI * 2);
}

export function drawBulletsAndShards() {
    // 5. --- BULLETS & ENEMIES ---
    Globals.bullets.forEach(b => {
        Globals.ctx.save(); Globals.ctx.translate(b.x, b.y);

        // Rotation: Velocity + Spin
        let rot = Math.atan2(b.vy, b.vx);
        if (b.animated) rot += b.spinAngle || 0;
        Globals.ctx.rotate(rot);

        Globals.ctx.fillStyle = b.colour || 'yellow';
        Globals.ctx.strokeStyle = b.colour || 'yellow';
        Globals.ctx.lineWidth = 2;

        const s = b.size || 5;
        if (b.bubbles) { // a soap bubble: see-through, a rim, a shine, and a wobble
            const w = 1 + Math.sin((Date.now() - b.createdAt) / 90) * 0.12;
            Globals.ctx.scale(w, 2 - w);
            Globals.ctx.beginPath(); Globals.ctx.arc(0, 0, s, 0, Math.PI * 2);
            Globals.ctx.fillStyle = 'rgba(190, 235, 255, 0.25)'; Globals.ctx.fill();
            Globals.ctx.strokeStyle = 'rgba(220, 245, 255, 0.85)'; Globals.ctx.lineWidth = 1.5; Globals.ctx.stroke();
            Globals.ctx.beginPath(); Globals.ctx.arc(-s * 0.35, -s * 0.35, s * 0.25, 0, Math.PI * 2);
            Globals.ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'; Globals.ctx.fill();
            Globals.ctx.restore();
            return;
        }
        drawSides(Globals.ctx, () => bulletPath(b, s), b.colour || 'yellow', Math.min(12, s * 1.5), { hollow: !b.filled });
        Globals.ctx.beginPath();
        bulletPath(b, s);

        if (b.filled) Globals.ctx.fill();
        else Globals.ctx.stroke();

        Globals.ctx.restore();

        // SPARKLY EFFECT (Legendary)
        if (b.sparkly && Math.random() < 0.3) {
            Globals.particles.push({
                x: b.x + (Math.random() - 0.5) * 5,
                y: b.y + (Math.random() - 0.5) * 5,
                vx: (Math.random() - 0.5) * 1,
                vy: (Math.random() - 0.5) * 1,
                life: 0.5,
                maxLife: 0.5,
                size: 2,
                color: 'gold'
            });
        }
    });
}

export function spawnBulletShards(b) {
    const ex = Globals.gun.Bullet.Explode;
    for (let j = 0; j < ex.shards; j++) {
        const angle = (Math.PI * 2 / ex.shards) * j;
        Globals.bullets.push({
            x: b.x,
            y: b.y,
            vx: Math.cos(angle) * 5,
            vy: Math.sin(angle) * 5,
            life: ex.shardRange,
            damage: ex.damage,
            size: ex.size,
            isShard: true,
            colour: b.colour,
            canDamagePlayer: b.canDamagePlayer || false,
            hasLeftPlayer: true, // Shards hurt immediately (no safety buffer)
        });
    }
}
