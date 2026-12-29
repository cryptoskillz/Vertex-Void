// Bombs.js - Bombs: dropping, physics, remote detonation, interaction and drawing.
// Moved out of Entities.js unchanged (Dec 2026).
import { drawSides } from './Glasses.js';
import { Globals } from './Globals.js';
import { log, keyText } from './Utils.js';
import { SFX } from './Audio.js';
import { emit, EVENTS } from './Events.js';
import { BOUNDARY } from './Constants.js';
import { bombId } from './Persistence.js';
import { takeDamage } from './Entities.js';
import { blastPuzzle } from './Puzzles.js';
import { blastObstacles } from './Obstacles.js';
import { aimVector, moveVector } from './RoomModifiers.js';

// Confetti everywhere, a heart over everyone in the room, and the Keeper has something to say about it
// (once a run: Narrator.js)
const CONFETTI = ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#9b59b6', '#ff79c6', '#ffffff'];
export function confettiPop(b) {
    for (let i = 0; i < 70; i++) {
        const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 6;
        Globals.particles.push({
            x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2,
            life: 1.2 + Math.random() * 0.6, maxLife: 1.8, size: 3 + Math.random() * 3,
            color: CONFETTI[i % CONFETTI.length]
        });
    }
    const until = Date.now() + 3000;
    Globals.enemies.forEach(en => { if (!en.isDead) en.heartUntil = until; }); // (just a heart: they don't change)
    emit(EVENTS.CONFETTI, {});
}

export async function dropBomb() {
    if (!bombId()) return false;

    // Parse Timer Config
    let timerDuration = 1000;
    let timerShow = true;

    // Safety check just in case Globals.bomb is minimal
    const bombConf = Globals.bomb || {};

    // Check Max Drop Limit
    if (bombConf.maxDrop && Globals.bombs.filter(b => !b.fromBoss).length >= bombConf.maxDrop) {
        log("Max bombs reached!");
        return false;
    }

    if (typeof bombConf.timer === 'object' && bombConf.timer !== null) {
        timerDuration = Number(bombConf.timer.time) || 1000;
        timerShow = bombConf.timer.show !== false;
        if (bombConf.timer.active === false) timerDuration = Infinity;
    } else {
        // Handle number or missing
        timerDuration = Number(bombConf.timer);
        // Handle number or missing
        timerDuration = Number(bombConf.timer);
        if (isNaN(timerDuration)) timerDuration = 1000;
    }

    // DEBUG LOG
    log("Dropping Bomb Config:", bombConf);
    log("Calculated Timer Duration:", timerDuration);
    log("Timer Show:", timerShow);

    const baseR = Globals.bomb.size || 20;
    const maxR = Globals.bomb.explosion?.radius || Globals.bomb.radius || 120;
    const gap = 6;
    const backDist = Globals.player.size + baseR + gap;

    const isMoving = (Globals.keys['KeyW'] || Globals.keys['KeyA'] || Globals.keys['KeyS'] || Globals.keys['KeyD']);
    const isShooting = (Globals.keys['ArrowUp'] || Globals.keys['ArrowLeft'] || Globals.keys['ArrowDown'] || Globals.keys['ArrowRight']);

    // Determine Drop Direction (Facing)
    let dirX = 0;
    let dirY = 0;

    if (isMoving) {
        // Use Movement Direction
        [dirX, dirY] = moveVector();
    } else if (isShooting) {
        // Use Shooting Direction
        [dirX, dirY] = aimVector();
    } else {
        // Fallback to Last Moved
        dirX = (Globals.player.lastMoveX === undefined && Globals.player.lastMoveY === undefined) ? 0 : (Globals.player.lastMoveX || 0);
        dirY = (Globals.player.lastMoveX === undefined && Globals.player.lastMoveY === undefined) ? 1 : (Globals.player.lastMoveY || 0);
    }

    let dropX, dropY, dropVx = 0, dropVy = 0;

    if (isMoving) {
        // MOVING: Drop Behind
        dropX = Globals.player.x - (dirX * backDist);
        dropY = Globals.player.y - (dirY * backDist);
        dropVx = dirX * 2;
        dropVy = dirY * 2;
    } else {
        // STATIONARY: Drop IN FRONT (Pushable)
        dropX = Globals.player.x + (dirX * backDist);
        dropY = Globals.player.y + (dirY * backDist);
    }

    // Check if drop position overlaps with an existing bomb
    let canDrop = true;
    for (const b of Globals.bombs) {
        const dist = Math.hypot(dropX - b.x, dropY - b.y);
        if (dist < (b.baseR || 15) * 2) {
            canDrop = false;
            break;
        }
    }

    // Check overlaps with chests
    if (canDrop) {
        for (const chest of Globals.chests) {
            if (chest.state !== 'closed' && chest.state !== 'open') continue; // Only physical chests

            // Simple Box Collision Check (Bomb is Point or Small Circle)
            // Chest is Rect (x, y, w, h)
            // Expand chest box by Bomb Radius roughly
            const bombR = baseR || 15;
            const buffer = 5;

            if (dropX + bombR > chest.x - buffer &&
                dropX - bombR < chest.x + chest.width + buffer &&
                dropY + bombR > chest.y - buffer &&
                dropY - bombR < chest.y + chest.height + buffer) {

                canDrop = false;
                log("Bomb drop blocked by Chest collision");
                break;
            }
        }
    }

    // Wall Check
    if (dropX < BOUNDARY || dropX > Globals.canvas.width - BOUNDARY || dropY < BOUNDARY || dropY > Globals.canvas.height - BOUNDARY) {
        if (!isMoving) {
            // Clamp & Push Logic
            let pushAngle = 0;
            let clamped = false;

            if (dropX < BOUNDARY) { dropX = BOUNDARY + baseR; pushAngle = 0; clamped = true; }
            else if (dropX > Globals.canvas.width - BOUNDARY) { dropX = Globals.canvas.width - BOUNDARY - baseR; pushAngle = Math.PI; clamped = true; }

            if (dropY < BOUNDARY) { dropY = BOUNDARY + baseR; pushAngle = Math.PI / 2; clamped = true; }
            else if (dropY > Globals.canvas.height - BOUNDARY) { dropY = Globals.canvas.height - BOUNDARY - baseR; pushAngle = -Math.PI / 2; clamped = true; }

            if (clamped) {
                const pushDist = backDist + 5;
                Globals.player.x = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.width - BOUNDARY - Globals.player.size, dropX + Math.cos(pushAngle) * pushDist));
                Globals.player.y = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.height - BOUNDARY - Globals.player.size, dropY + Math.sin(pushAngle) * pushDist));
                canDrop = true;
            } else {
                canDrop = false;
            }
        } else {
            canDrop = false;
        }
    }

    if (!canDrop) {
        log("Can't drop bomb");
        SFX.cantDoIt();
        return false;
    }

    // Check Delay
    const bombDelay = (Globals.bomb?.fireRate || 2) * 1000;
    if (Date.now() - (Globals.player.lastBomb || 0) < bombDelay) return false;

    Globals.player.lastBomb = Date.now();

    // Create Bomb
    const bomb = {
        x: dropX,
        y: dropY,
        vx: dropVx,
        vy: dropVy,
        baseR: baseR,
        maxR: maxR,
        damage: Globals.bomb.damage || 1,
        // What the blast does to enemies: explosion.enemyDamage (bombs hit enemies much harder than you; with
        // only "damage", a bomb did 2 to a 25 hp tank). Without it, the same as to you
        enemyDamage: Globals.bomb.explosion?.enemyDamage ?? Globals.bomb.damage ?? 1,
        timer: timerDuration, // Duration
        timerShow: timerShow,
        timerStart: Date.now(),
        exploding: false,
        type: bombId(), // Use Player's bomb type
        color: Globals.bomb.colour || 'yellow', // Default color
        canShoot: !!Globals.bomb.canShoot, // Shootable?
        solid: !!Globals.bomb.solid,       // Solid?
        remoteDetonate: Globals.bomb.remoteDetonate || Globals.bomb.remoteDenoate || null, // old misspelling kept for saved configs
        explodeAt: Date.now() + timerDuration,
        explosionDuration: Globals.bomb.explosion?.expirationDuration || Globals.bomb.explosion?.explosionDuration || 300,
        explosionColour: Globals.bomb.explosion?.explosionColour || Globals.bomb.colour || 'white',
        explosionRadius: Globals.bomb.explosion?.radius || Globals.bomb.radius || 100, // Explicit radius prop
        canDamagePlayer: !!(Globals.bomb.explosion?.canDamagePlayer),
        // The pacifier bomb (a pacifist run's prize): a confetti party, not a blast. Crates, bomb switches and hidden doors
        // still go; nobody is hurt or pushed, so nothing is killed
        confetti: !!Globals.bomb.explosion?.confetti,

        // Physics
        moveable: !!Globals.bomb.moveable,
        physics: Globals.bomb.physics || { friction: 0.9, mass: 1, restitution: 0.5 },
        friction: Globals.bomb.physics?.friction || 0.9, // Direct access for convenience

        // Interaction
        canInteract: Globals.bomb.canInteract || {},

        // Doors
        doors: Globals.bomb.doors || {},
        openLockedDoors: !!Globals.bomb.doors?.openLockedDoors,
        openRedDoors: !!Globals.bomb.doors?.openRedDoors,
        openSecretRooms: !!Globals.bomb.doors?.openSecretRooms
    };

    // Add to Active Bombs
    Globals.bombs.push(bomb);

    return true;
}

export function updateRemoteDetonation() {
    let detonated = false;

    for (let i = 0; i < Globals.bombs.length; i++) {
        const b = Globals.bombs[i];
        if (!b.exploding && b.remoteDetonate?.active) {
            const keyName = b.remoteDetonate.key || "space";

            let isPressed = false;
            // Use Globals.keys
            if (keyName.toLowerCase() === "space" && Globals.keys["Space"]) isPressed = true;
            else if (Globals.keys[keyName]) isPressed = true;

            if (isPressed) {
                b.exploding = true;
                b.explosionStartAt = Date.now();
                detonated = true;

                // Respect detonateAll setting (default to true/undefined behavior acts as true)
                // If false, only detonate one per press
                if (b.remoteDetonate.detonateAll === false) {
                    break;
                }
            }
        }
    }

    if (detonated) {
        SFX.explode(0.3);
        if (Globals.keys["Space"]) Globals.keys["Space"] = false;
    }
}

export function updateBombInteraction() {
    if (!Globals.keys["Space"]) return;

    let kicked = false;
    // Find closest kickable bomb
    let closestB = null;
    let minD = Infinity;

    Globals.bombs.forEach(b => {
        if (b.canInteract?.active && b.canInteract.type === 'kick') {
            const d = Math.hypot(b.x - Globals.player.x, b.y - Globals.player.y);
            const kickRange = b.canInteract.distance || 60; // Default range

            if (d < kickRange && d < minD) {
                minD = d;
                closestB = b;
            }
        }
    });

    if (closestB) {
        // Calculate kick angle (from player to bomb)
        const angle = Math.atan2(closestB.y - Globals.player.y, closestB.x - Globals.player.x);
        const force = Globals.player.physics?.strength || 15; // Kick strength based on player stats

        // Apply velocity (physics must be enabled on bomb)
        closestB.vx = Math.cos(angle) * force;
        closestB.vy = Math.sin(angle) * force;

        log("Bomb Kicked!");
        kicked = true;
    }

    if (kicked) Globals.keys["Space"] = false; // Consume input
}

export function checkRemoteExplosions() {
    const now = Date.now();
    // Scan all visited rooms for saved bombs
    Object.keys(Globals.levelMap).forEach(key => {
        // Skip current room (handled by normal update)
        if (key === `${Globals.player.roomX},${Globals.player.roomY}`) return;

        const roomData = Globals.levelMap[key];
        if (roomData && roomData.savedBombs) {
            roomData.savedBombs.forEach(b => {
                // Check if exploded remotely and hasn't triggered shake yet
                if (b.explodeAt && now > b.explodeAt && !b.remoteShakeTriggered) {

                    // Trigger Shake
                    Globals.screenShake.power = 5;
                    Globals.screenShake.endAt = now + 300; // Short shake

                    // Mark as triggered so it doesn't loop forever
                    b.remoteShakeTriggered = true;

                    log(`Remote Explosion detected in room ${key}!`);
                }
            });
        }
    });
}

const MAX_BOMB_FRICTION = 0.98;
const MAX_BOMB_SPEED = 50; // above the 45 kick, so normal kicks are unchanged

export function updateBombsPhysics() {
    Globals.bombs.forEach(b => {
        if (b.exploding) return; // Don't move exploding bombs

        // The walls, which move in when the room shrinks
        const r = b.baseR || 15;
        const shrink = Globals.roomShrinkSize || 0;
        const { width: w, height: h } = Globals.canvas;
        const minX = Math.min(BOUNDARY + shrink + r, w / 2), maxX = w - minX;
        const minY = Math.min(BOUNDARY + shrink + r, h / 2), maxY = h - minY;
        if (shrink > 0) { // closing walls push resting bombs along
            b.x = Math.max(minX, Math.min(maxX, b.x));
            b.y = Math.max(minY, Math.min(maxY, b.y));
        }

        // Apply Velocity
        if (Math.abs(b.vx) > 0.1 || Math.abs(b.vy) > 0.1) {
            b.x += b.vx;
            b.y += b.vy;

            // Friction: below 1 or the bomb speeds up every frame (ghost bomb had 1.5 and zoomed off)
            const friction = Math.min(Math.max(b.physics?.friction ?? 0.9, 0), MAX_BOMB_FRICTION);
            b.vx *= friction;
            b.vy *= friction;

            // Speed cap, so a bomb never skips across the room in one frame
            const speed = Math.hypot(b.vx, b.vy);
            if (speed > MAX_BOMB_SPEED) {
                b.vx *= MAX_BOMB_SPEED / speed;
                b.vy *= MAX_BOMB_SPEED / speed;
            }

            // Stop if too slow
            if (Math.abs(b.vx) < 0.1) b.vx = 0;
            if (Math.abs(b.vy) < 0.1) b.vy = 0;

            // Wall Collisions (Bounce/Stop)
            const res = -(b.physics?.restitution ?? 0.5);
            if (b.x < minX) { b.x = minX; b.vx *= res; }
            if (b.x > maxX) { b.x = maxX; b.vx *= res; }
            if (b.y < minY) { b.y = minY; b.vy *= res; }
            if (b.y > maxY) { b.y = maxY; b.vy *= res; }

            // Bomb vs Enemy Collision (Explode OR Bounce)
            if (b.canInteract?.explodeOnImpact || Math.abs(b.vx) > 0.5 || Math.abs(b.vy) > 0.5) {
                for (const en of Globals.enemies) {
                    if (en.isDead) continue;
                    const dist = Math.hypot(b.x - en.x, b.y - en.y);
                    if (dist < r + en.size) {
                        if (b.canInteract?.explodeOnImpact) {
                            // Boom
                            // bullets = [];
                            // bombs = [];
                            // particles = [];
                            // roomStartTime = Date.now();
                            // ghostSpawned = false; // Reset Ghost Timer

                            // Check if visited before
                            // Check if visited before
                            const coord = `${Globals.player.roomX},${Globals.player.roomY}`;
                            b.exploding = true;
                            b.explosionStartAt = Date.now();
                            b.vx = 0; b.vy = 0;
                            break;
                        } else {
                            // Bounce
                            const dx = b.x - en.x;
                            const dy = b.y - en.y;
                            const len = Math.hypot(dx, dy);
                            // Avoid divide by zero
                            if (len > 0) {
                                const nx = dx / len;
                                const ny = dy / len;

                                // Reflect velocity: v' = v - 2 * (v . n) * n
                                const dot = b.vx * nx + b.vy * ny;
                                b.vx -= 2 * dot * nx;
                                b.vy -= 2 * dot * ny;

                                // Push out to avoid sticking
                                b.x += nx * 5;
                                b.y += ny * 5;

                                // Friction/Dampening
                                b.vx *= 0.8;
                                b.vy *= 0.8;
                            }
                        }
                    }
                }
            }

            // Bomb vs Bomb Collision (Solid only)
            if (b.solid) {
                // To avoid checking the same pair twice, we just check against the rest of the array
                // We'll iterate manually since this is inside a forEach
                for (let j = 0; j < Globals.bombs.length; j++) {
                    const b2 = Globals.bombs[j];
                    if (b === b2 || !b2.solid || b2.exploding) continue;

                    const dx = b.x - b2.x;
                    const dy = b.y - b2.y;
                    const dist = Math.hypot(dx, dy);
                    const r1 = b.baseR || 15;
                    const r2 = b2.baseR || 15;
                    const minDist = r1 + r2;

                    if (dist < minDist && dist > 0) {
                        const overlap = minDist - dist;
                        const nx = dx / dist;
                        const ny = dy / dist;

                        // Push both bombs apart equally (assuming similar mass for simplicity)
                        b.x += nx * (overlap / 2);
                        b.y += ny * (overlap / 2);
                        b2.x -= nx * (overlap / 2);
                        b2.y -= ny * (overlap / 2);

                        // Basic elastic bounce
                        const vxDiff = b.vx - b2.vx;
                        const vyDiff = b.vy - b2.vy;
                        const dot = vxDiff * nx + vyDiff * ny;

                        if (dot < 0) { // Only bounce if moving towards each other
                            const m1 = b.physics?.mass || 1.5;
                            const m2 = b2.physics?.mass || 1.5;
                            const res = Math.min(b.physics?.restitution || 0.5, b2.physics?.restitution || 0.5);

                            const impulse = -(1 + res) * dot / ((1 / m1) + (1 / m2));

                            b.vx += (impulse / m1) * nx;
                            b.vy += (impulse / m1) * ny;
                            b2.vx -= (impulse / m2) * nx;
                            b2.vy -= (impulse / m2) * ny;
                        }
                    }
                }
            }
        }
    });
}

export function drawBombs(doors) {
    const now = Date.now();
    const ctx = Globals.ctx;

    // 3. --- BOMBS (Explosion & Door Logic) ---
    for (let i = Globals.bombs.length - 1; i >= 0; i--) {
        const b = Globals.bombs[i];
        if (!b.exploding && now >= b.explodeAt) {
            b.exploding = true;
            b.explosionStartAt = now;
            SFX.explode(0.3);
            if (b.confetti) confettiPop(b);

            if (Globals.screenShake) {
                Globals.screenShake.power = 20;
                Globals.screenShake.endAt = now + 500;
            }
        }

        if (b.exploding) {
            const p = Math.min(1, (now - b.explosionStartAt) / b.explosionDuration);
            const r = b.baseR + (b.maxR - b.baseR) * p;

            if (!b.didDoorCheck) {
                b.didDoorCheck = true;
                Object.entries(doors).forEach(([dir, door]) => {
                    let dX = door.x ?? Globals.canvas.width / 2, dY = door.y ?? Globals.canvas.height / 2;
                    const s = Globals.roomShrinkSize || 0; // doors move in with the walls
                    if (dir === 'top') dY = s; if (dir === 'bottom') dY = Globals.canvas.height - s;
                    if (dir === 'left') dX = s; if (dir === 'right') dX = Globals.canvas.width - s;

                    // If bomb blast hits the door
                    const distCheck = Math.hypot(b.x - dX, b.y - dY);
                    if (distCheck < b.maxR + 30) {
                        if (!door.unbombable) {
                            // log("Bomb hit door:", dir, "locked:", door.locked, "hidden:", door.hidden, "openSecretRooms:", b.openSecretRooms); // Debug
                            if (b.openLockedDoors && (door.locked === 1 || door.locked === true)) door.locked = 0; // Unlock standard locks
                            if (b.openRedDoors) {
                                // Force open even if enemies are present
                                door.forcedOpen = true;
                            }
                            if (b.openSecretRooms && door.hidden) {
                                door.hidden = false;
                                door.active = true;
                                log("Secret Room Revealed:", dir);
                            }
                        } else {
                            log("Bomb hit UNBOMBABLE door, ignoring.");
                        }
                    }
                });
            }

            // --- PLAYER PUSHBACK ---
            // Treat explosion as expanding solid circle
            const distToPlayer = Math.hypot(b.x - Globals.player.x, b.y - Globals.player.y);
            const safetyRadius = r + Globals.player.size + 2; // +2 padding

            if (distToPlayer < safetyRadius && !b.confetti) {
                // Push player out
                let dx = Globals.player.x - b.x;
                let dy = Globals.player.y - b.y;

                // Handle perfect overlap
                if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) {
                    dx = (Math.random() - 0.5);
                    dy = (Math.random() - 0.5);
                }

                const len = Math.hypot(dx, dy);
                if (len > 0) {
                    const nx = dx / len;
                    const ny = dy / len;
                    const pushDist = safetyRadius - len;

                    Globals.player.x += nx * pushDist;
                    Globals.player.y += ny * pushDist;

                    // Clamp to bounds
                    Globals.player.x = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.width - BOUNDARY - Globals.player.size, Globals.player.x));
                    Globals.player.y = Math.max(BOUNDARY + Globals.player.size, Math.min(Globals.canvas.height - BOUNDARY - Globals.player.size, Globals.player.y));
                }
            }

            if (!b.didDamage) {
                b.didDamage = true;

                // Blasts break crates
                blastObstacles(b.x, b.y, b.maxR);
                blastPuzzle(b.x, b.y, b.maxR); // and a puzzle room's bomb switches

                // --- PLAYER DAMAGE ---
                if (b.canDamagePlayer && !b.confetti) {
                    const distPlayer = Math.hypot(b.x - Globals.player.x, b.y - Globals.player.y);
                    if (distPlayer < b.maxR) {
                        // takeDamage handles invulnerability checks
                        takeDamage(b.damage || 1);
                    }
                }

                Globals.enemies.forEach(en => {
                    if (b.confetti) return; // (a party hurts no one)
                    if (b.fromBoss && !b.setOff) return; // a boss's bomb only hurts them if you set it off
                    const distEn = Math.hypot(b.x - en.x, b.y - en.y);
                    // The blast reaches the edge of an enemy, not just its middle (big ones were often missed)
                    if (distEn - (en.size || 15) < b.maxR) {
                        // FIX: check invulnerability AND Boss Intro
                        if (Globals.bossIntroEndTime && Date.now() < Globals.bossIntroEndTime) return;

                        // --- OCCLUSION CHECK: Is there a solid enemy in the way? ---
                        let blocked = false;
                        for (const blocker of Globals.enemies) {
                            if (blocker === en) continue; // Don't block self
                            if (blocker.isDead) continue; // Dead don't block
                            // Only an enemy made to shield ("blocksBlasts": true) stops a blast. Every grunt is solid, so
                            // with solid ones blocking, a crowd shielded itself and bombs felt weak.
                            if (!blocker.blocksBlasts) continue;

                            // Optimization: Blocker must be closer than the target
                            const distBlocker = Math.hypot(b.x - blocker.x, b.y - blocker.y);
                            if (distBlocker >= distEn) continue;

                            // Collision Check: Line Segment (Bomb -> Target) vs Circle (Blocker)
                            // Project Blocker onto Line Segment
                            const dx = en.x - b.x;
                            const dy = en.y - b.y;
                            const lenSq = dx * dx + dy * dy;
                            if (lenSq === 0) continue; // Overlap?

                            // t = projection factor
                            // Vector Bomb->Blocker (bx, by)
                            const bx = blocker.x - b.x;
                            const by = blocker.y - b.y;

                            // Dot Product
                            let t = (bx * dx + by * dy) / lenSq;
                            t = Math.max(0, Math.min(1, t)); // Clamp to segment

                            // Closest Point on segment
                            const closestX = b.x + t * dx;
                            const closestY = b.y + t * dy;

                            // Distance from Blocker Center to Closest Point
                            const distToLine = Math.hypot(blocker.x - closestX, blocker.y - closestY);

                            if (distToLine < (blocker.size || 25)) {
                                blocked = true;
                                log(`Blast Blocked! Target: ${en.type} saved by ${blocker.type}`);
                                break;
                            }
                        }

                        if (blocked) return;
                        if (en.isStatDisplay || en.onShow) return; // trophies
                        if ((en.limbs && en.indestructible) || en.walledIn) return; // shoot its limbs (or walls) off first

                        en.hp -= b.enemyDamage ?? b.damage;
                        en.lastHitBy = 'weapon';
                        if (en.type === 'ghost') Globals.ghostHP = en.hp; // Sync Persistence
                        en.hitTimer = 10; // Visual flash
                        // Death Logic
                        // (a boss, mini or not, is left to updateEnemies, which gives its rewards and ends the fight)
                        if (en.hp <= 0 && !en.isDead && en.type !== 'boss' && en.type !== 'miniboss') {
                            en.isDead = true;
                            en.deathTimer = 30; // Matches bullet logic
                            log(`Enemy killed by bomb! Type: ${en.type}`);
                            if (en.type === 'boss') SFX.explode(0.5);
                        }
                    }
                });

                // CHAIN REACTIONS
                Globals.bombs.forEach(otherBomb => {
                    if (otherBomb !== b && !otherBomb.exploding) {
                        const dist = Math.hypot(b.x - otherBomb.x, b.y - otherBomb.y);
                        // Trigger if within blast radius
                        if (dist < b.maxR + otherBomb.baseR) {
                            // Instant detonate
                            otherBomb.exploding = true;
                            otherBomb.explosionStartAt = now; // Sync? Or delay slightly?
                            // Let's act immediately in next loop or force it?
                            // Setting exploding=true will handle it next frame or loop.
                            // But usually we want chain to feel instantaneous or rippling.
                            // Let's set startAt to now to trigger logic next frame.
                            otherBomb.explodeAt = now;
                        }
                    }
                });
            }

            // Draw Explosion
            // Draw Explosion (Shockwave + Core)
            const color = b.explosionColour || "white";

            // 1. Central Flash (Initial Bang) - Rapid Fade White
            if (p < 0.2) {
                const flashP = p * 5; // 0 to 1 over 0.2s
                ctx.fillStyle = "white";
                ctx.globalAlpha = 1 - flashP;
                ctx.beginPath();
                ctx.arc(b.x, b.y, r * 0.6, 0, Math.PI * 2);
                ctx.fill();
            }

            // 2. Shockwave Ring (Expanding Outline)
            ctx.strokeStyle = color;
            ctx.lineWidth = 15 * (1 - p); // Starts thick, thins out
            ctx.globalAlpha = Math.max(0, (1 - p)); // Linear fade
            ctx.beginPath();
            ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
            ctx.stroke();

            // 3. Inner Blast (Core Fume)
            ctx.fillStyle = color;
            ctx.globalAlpha = Math.max(0, (1 - p) * 0.4); // Subtle fill
            ctx.beginPath();
            ctx.arc(b.x, b.y, r * 0.9, 0, Math.PI * 2);
            ctx.fill();

            ctx.globalAlpha = 1; // Reset

            if (p >= 1) {
                // Remove bomb
                Globals.bombs.splice(i, 1);
            }
        } else {
            // Draw ticking bomb
            ctx.save();
            ctx.translate(b.x, b.y);

            // Pulse effect?
            const pulse = 1 + Math.sin(now / 100) * 0.1;
            ctx.scale(pulse, pulse);

            // Draw Body (Geometric Sphere)
            const mainColor = b.colour || b.color || "#333";
            drawSides(ctx, c => c.arc(0, 0, b.baseR, 0, Math.PI * 2), mainColor, 14);
            ctx.fillStyle = mainColor;
            ctx.beginPath();
            ctx.arc(0, 0, b.baseR, 0, Math.PI * 2);
            ctx.fill();

            // Shine (Top Left)
            ctx.fillStyle = "rgba(255,255,255,0.4)";
            ctx.beginPath();
            ctx.arc(-b.baseR * 0.3, -b.baseR * 0.3, b.baseR * 0.25, 0, Math.PI * 2);
            ctx.fill();

            // Cap (Top Rect)
            const capW = b.baseR * 0.6;
            const capH = b.baseR * 0.3;
            const capY = -b.baseR * 0.9;
            ctx.fillStyle = "#555";
            ctx.fillRect(-capW / 2, capY - capH, capW, capH);

            // Fuse (Bezier Curve)
            ctx.strokeStyle = "#8e44ad"; // Darker Fuse
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, capY - capH);
            const fuseTipX = capW * 0.8;
            const fuseTipY = capY - capH - (b.baseR * 0.6);
            ctx.quadraticCurveTo(0, capY - capH - 10, fuseTipX, fuseTipY);
            ctx.stroke();

            // Spark (Flickering Star) at Fuse Tip
            if (now % 200 < 100) { // Flicker based on time
                ctx.fillStyle = "#f1c40f"; // Yellow Spark
                ctx.beginPath();
                ctx.arc(fuseTipX, fuseTipY, 4, 0, Math.PI * 2);
                ctx.fill();

                ctx.fillStyle = "#e67e22"; // Orange Core
                ctx.beginPath();
                ctx.arc(fuseTipX, fuseTipY, 2, 0, Math.PI * 2);
                ctx.fill();
            }

            // Draw Timer Text?
            if (b.timerShow && isFinite(b.explodeAt)) {
                ctx.fillStyle = "black";
                ctx.font = "bold 14px Arial";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                const remaining = Math.max(0, ((b.explodeAt - now) / 1000).toFixed(1));
                ctx.fillText(remaining, 0, 5);
            }

            // Draw Remote Key Indicator (in center)
            if (b.remoteDetonate && b.remoteDetonate.active) {
                const key = keyText((b.remoteDetonate.key || "SPACE").toUpperCase());
                ctx.fillStyle = "white";
                ctx.font = "bold 12px monospace";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                // Center it (override timer if timer hidden, or stack?)
                // Usually remote bombs have hidden timer. If both, stack.
                const y = (b.timerShow && isFinite(b.explodeAt)) ? -8 : 0;
                ctx.fillText(`[${key}]`, 0, y);
            }

            ctx.restore();
        }
    }
}

export function updateBombDropping() {
    if (Globals.keys['KeyB']) {
        // 1. Check Inventory
        const bombCount = Globals.player.inventory?.bombs || 0;

        if (bombCount <= 0) {
            // Error Sound (Debounced)
            const now = Date.now();
            if (now - (Globals.player.lastBombError || 0) > 500) {
                SFX.cantDoIt();
                Globals.player.lastBombError = now;
            }
            return;
        }

        // 2. Check Type (Should always exist)
        if (bombId()) {
            dropBomb().then(dropped => {
                if (dropped) {
                    Globals.player.inventory.bombs--;
                }
            });
        }
    }
}
