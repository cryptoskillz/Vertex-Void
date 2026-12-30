// Render.js - Render: the main draw() pass plus portals, switches, doors, room objects, screen shake and the ghost border.
// Moved out of Game.js unchanged (Dec 2026).
import { boxSides, drawDoorSides, drawRoomWalls, drawSides } from './Glasses.js';
import { drawPlayerLine } from './Narrator.js';
import { drawRoomFade } from './Curtain.js';
import { drawDark, drawIce, drawWind, drawMirror, drawSqueezeEdge, squeezeBox, squeezeWarp } from './ModifierEffects.js';
import { wantedPosterShown } from './Trophies.js';
import { Globals } from './Globals.js';
import { DOOR_SIZE, DOOR_REACH, DOOR_THICKNESS, DEBUG_FLAGS } from './Constants.js';
import { triggerSpeech, keyText } from './Utils.js';
import { updateUI, drawMinimap, drawTutorial, drawBossIntro, drawRoomIntro, drawDebugLogs, drawFloatingTexts } from './UI.js';
import { isStartRoom } from './Level.js';
import { drawPlayer, drawBulletsAndShards, drawItems, drawEnemies, drawBombs } from './Entities.js';
import { drawChests } from './Chests.js';
import { drawSwitches } from './Switches.js';
import { update } from './Game.js';
import { isRoomLocked } from './Rooms.js';
import { drawPuzzles } from './Puzzles.js';
import { drawObstacles } from './Obstacles.js';
import { drawBossWarnings, drawBossEffects } from './Bosses.js';
import { drawWave } from './Wave.js';
import { doorOutlinesOn } from './HUD.js';
import { fitCanvas, squeezeView } from './Viewport.js';
import { drawBackdrop } from './Backdrop.js';
import { drawDoorMarks, drawRoomFeatures } from './RoomFeatures.js';
import { drawFinale } from './RushFinale.js';

// --- MATRIX RAIN GLOBAL EFFECT ---
function drawMatrixRain() {
    // Lazy Init Columns
    if (!Globals.matrixDrops || Globals.matrixDrops.length !== Math.floor(Globals.canvas.width / 20)) {
        const cols = Math.floor(Globals.canvas.width / 20);
        Globals.matrixDrops = Array.from({ length: cols }, () => ({
            y: Math.random() * Globals.canvas.height, // Random start
            speed: Math.random() * 5 + 3, // Fast fall (3-8)
            chars: "01"
        }));
    }

    Globals.ctx.save();
    Globals.ctx.font = '15px monospace';
    // Use semi-transparent context for trails? No, clearRect kills it.
    // Instead simulate trails by drawing head + tail segments

    Globals.matrixDrops.forEach((d, i) => {
        // Draw Head (Bright)
        Globals.ctx.fillStyle = '#0f0';
        const char = Math.random() > 0.5 ? "1" : "0";
        Globals.ctx.fillText(char, i * 20, d.y);

        // Draw Tail (Faint)
        Globals.ctx.fillStyle = 'rgba(0, 255, 0, 0.3)';
        Globals.ctx.fillText(Math.random() > 0.5 ? "1" : "0", i * 20, d.y - 15);
        Globals.ctx.fillStyle = 'rgba(0, 255, 0, 0.1)';
        Globals.ctx.fillText(Math.random() > 0.5 ? "1" : "0", i * 20, d.y - 30);

        // Move
        if (Math.random() > 0.98) d.y = 0; // Random Reset
        d.y += d.speed;

        // Wrap
        if (d.y > Globals.canvas.height) {
            d.y = 0;
            d.speed = Math.random() * 5 + 3;
        }
    });

    Globals.ctx.restore();
}

//draw loop
export async function draw() {
    if (Globals.isInitializing) {
        requestAnimationFrame(() => { draw(); });
        return;
    }
    fitCanvas(Globals.canvas, Globals.roomData?.scroll ? Globals.player : null); // the room fills the window; a scroll room follows you (Viewport.js)
    drawBackdrop(); // the space round a room that turns, wobbles or ripples (Backdrop.js)
    squeezeView(Globals.canvas, squeezeBox(), squeezeWarp()); // a squeeze room: only what is left of it shows
    const aliveEnemies = Globals.enemies.filter(en => !en.isDead);
    const roomLocked = isRoomLocked();
    const doors = Globals.roomData.doors || {};
    await updateUI();
    Globals.ctx.clearRect(0, 0, Globals.canvas.width, Globals.canvas.height);

    // Trophy Room Background (Ghostly Effect)
    if (Globals.roomData && (Globals.roomData.type === 'trophy' || Globals.roomData._type === 'trophy')) {
        const w = Globals.canvas.width;
        const h = Globals.canvas.height;

        // Dark Base
        Globals.ctx.fillStyle = "#020205";
        Globals.ctx.fillRect(0, 0, w, h);

        // Procedural Fog/Orbs
        Globals.ctx.save();
        Globals.ctx.globalCompositeOperation = "screen"; // Make it glowy!
        const time = Date.now() * 0.0002;
        for (let i = 0; i < 15; i++) {
            // Random-ish movement based on time and index
            const x = ((Math.sin(time + i * 132.1) + 1) / 2) * w;
            const y = ((Math.cos(time * 0.7 + i * 35.2) + 1) / 2) * h;
            const s = 100 + Math.sin(time * 2 + i) * 50;
            const alpha = 0.05 + (Math.sin(time + i) * 0.03); // Slightly boosted alpha

            Globals.ctx.fillStyle = `rgba(100, 220, 255, ${alpha})`;
            Globals.ctx.beginPath();
            Globals.ctx.arc(x, y, s, 0, Math.PI * 2);
            Globals.ctx.fill();
        }
        Globals.ctx.restore();

        // Vignette Overlay
        const grad = Globals.ctx.createRadialGradient(w / 2, h / 2, w / 3, w / 2, h / 2, w * 0.8);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(1, "rgba(0,10,20,0.8)");
        Globals.ctx.fillStyle = grad;
        Globals.ctx.fillRect(0, 0, w, h);

        // Wanted Poster (If Ghost not killed)
        // (the trophy grid leaves this spot clear while it hangs)
        if (wantedPosterShown()) {
            const px = w / 2;
            const py = h / 2;

            Globals.ctx.save();
            Globals.ctx.translate(px, py);
            Globals.ctx.rotate(Math.sin(Date.now() * 0.001) * 0.05); // Subtle swing

            // FORCE DEFAULT COMPOSITE to avoid "weird mask" issues
            Globals.ctx.globalCompositeOperation = 'source-over';
            Globals.ctx.globalAlpha = 1.0;

            // Paper
            Globals.ctx.fillStyle = "#f4f1e1"; // Parchment
            Globals.ctx.fillRect(-80, -100, 160, 200); // Slightly larger
            Globals.ctx.strokeStyle = "#5d4037";
            Globals.ctx.lineWidth = 4;
            Globals.ctx.strokeRect(-80, -100, 160, 200);

            // Pin
            Globals.ctx.fillStyle = "#c0392b"; // Red Pin
            Globals.ctx.beginPath();
            Globals.ctx.arc(0, -85, 6, 0, Math.PI * 2);
            Globals.ctx.fill();

            // Text
            Globals.ctx.fillStyle = "#3e2723";
            Globals.ctx.textAlign = "center";
            Globals.ctx.font = "bold 24px monospace"; // Larger Header
            Globals.ctx.fillText("WANTED", 0, -60);

            Globals.ctx.font = "bold 20px monospace";
            Globals.ctx.fillText("DEAD", 0, 70);

            const ghostName = Globals.enemyTemplates?.ghost?.displayName || "Player Snr";

            // Auto-scale name if too long
            const maxW = 140;
            let fontSize = 20;
            Globals.ctx.font = `bold ${fontSize}px monospace`;
            while (Globals.ctx.measureText(ghostName).width > maxW && fontSize > 10) {
                fontSize--;
                Globals.ctx.font = `bold ${fontSize}px monospace`;
            }
            Globals.ctx.fillText(ghostName, 0, 90);

            // Ghost Sketch
            Globals.ctx.strokeStyle = "#3e2723";
            Globals.ctx.lineWidth = 2;
            Globals.ctx.beginPath();

            const r = 25;
            const gx = 0;
            const gy = -10;
            const skirtH = 30;

            // Head (Top Semicircle)
            Globals.ctx.arc(gx, gy, r, Math.PI, 0);

            // Right Side
            Globals.ctx.lineTo(gx + r, gy + skirtH);

            // Bottom Skirt (Waves Right to Left)
            const waves = 3;
            const wWidth = (r * 2) / waves;
            for (let i = 1; i <= waves; i++) {
                const wx = (gx + r) - (wWidth * i);
                const wy = gy + skirtH;
                const cX = (gx + r) - (wWidth * (i - 0.5));
                const cY = wy - 8;
                Globals.ctx.quadraticCurveTo(cX, cY, wx, wy);
            }
            Globals.ctx.lineTo(gx - r, gy); // Close Left side up

            Globals.ctx.closePath();
            Globals.ctx.stroke();

            // Eyes
            Globals.ctx.fillStyle = "#3e2723";
            Globals.ctx.beginPath();
            Globals.ctx.arc(gx - 8, gy - 5, 4, 0, Math.PI * 2); // Left Eye
            Globals.ctx.arc(gx + 8, gy - 5, 4, 0, Math.PI * 2); // Right Eye
            Globals.ctx.fill();

            // Mouth (O shape)
            Globals.ctx.beginPath();
            Globals.ctx.arc(gx, gy + 15, 6, 0, Math.PI * 2);
            Globals.ctx.stroke();


            Globals.ctx.restore();
        }
    }

    // Global Matrix Effect (Background)
    if (Globals.roomData && Globals.roomData.name === "Guns Lots of Guns") {
        Globals.roomData.isBoss = true; // Kept to lock the room if that was the intent

        drawMatrixRain();
    }
    // Ghost Trap Effect
    if (Globals.ghostTrapActive) {
        drawGhostBorder();
    }

    drawShake()
    drawIce() // an ice room's floor
    drawRoomWalls()
    drawDoors()
    drawDoorMarks(Globals.roomData.doors, DOOR_SIZE, DOOR_THICKNESS) // doors into item, challenge and sacrifice rooms
    drawObstacles() // Walls, crates and pits sit on the floor under everything else
    drawRoomFeatures() // item stands, the altar
    drawPuzzles() // a puzzle room's pads, switches, blocks, belts, targets, claw machine
    drawBossWarnings()
    drawBossSwitch() // Draw switch underneath entities
    drawStartRoomObjects(); // New: Draw start room specific floor items
    drawHomeRoomObjects();
    drawInactiveRoomPortals();
    drawSwitches();
    drawPortal(); // Draw portal on floor
    drawPlayer()
    drawMirror() // your reflection, in a mirror room
    drawSqueezeEdge(); // a squeeze room's border, where the room now ends
    drawPlayerLine();
    drawBulletsAndShards()
    drawBombs(doors)
    drawChests()
    drawItems() // Draw ground items
    drawEnemies()
    drawBossEffects()
    drawFinale() // the ghost, mocking you
    if (Globals.screenShake.power > 0) Globals.ctx.restore();

    // --- PARTICLES ---
    if (Globals.particles) {
        for (let i = Globals.particles.length - 1; i >= 0; i--) {
            const p = Globals.particles[i];
            Globals.ctx.save();
            Globals.ctx.globalAlpha = p.life;
            Globals.ctx.fillStyle = p.color || "white";
            Globals.ctx.beginPath();
            Globals.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            Globals.ctx.fill();
            Globals.ctx.restore();

            if (p.vx) p.x += p.vx;
            if (p.vy) p.y += p.vy;

            p.life -= 0.05; // Decay
            if (p.life <= 0) Globals.particles.splice(i, 1);
        }
    }

    // --- DRAW ROOM SHRINK VOID ---
    if (Globals.roomShrinkSize > 0) {
        drawShrinkVoid(Globals.ctx, Globals.roomShrinkSize, Globals.canvas.width, Globals.canvas.height);
        if (typeof Globals.ghostRoomShrinkCount !== 'number') Globals.ghostRoomShrinkCount = 0;
        Globals.ghostRoomShrinkCount++;

        // every 500 frames (approx 8s), ONLY if playing (not Game Over)
        // using 4 instead of STATES.GAMEOVER (which is likely 4 or 3)
        // Safest: Check player HP > 0
        if (Globals.ghostRoomShrinkCount % 500 === 0 && Globals.player.hp > 0) {
            //make the ghost say something from ghost_room_shrink using lore
            const ghostLore = Globals.speechData.types?.ghost_room_shrink || ["COME TO ME!"];
            //pick a random line from the ghost lore
            const ghostLine = ghostLore[Math.floor(Globals.random() * ghostLore.length)];

            // Find the ghost entity
            const ghost = Globals.enemies.find(e => e.type === 'ghost');
            if (ghost) {
                triggerSpeech(ghost, "ghost_room_shrink", ghostLine, true);
            }

        }
    }
    drawWind(); // Lines blowing past, in a wind room
    drawDark(); // Only a circle of light, in a dark room
    drawRoomFade(); // Through a door: the new room comes up out of the dark
    //drawStatsPanel();
    drawMinimap();
    if (!DEBUG_FLAGS.TEST_ROOM) drawTutorial();
    drawBossIntro();
    drawRoomIntro();
    // drawPortal() moved to before drawPlayer
    drawFloatingTexts(); // Draw notification texts on top
    drawWave(); // Bend the whole picture, in a wave room

    // --- SLEEP FADE EFFECT ---
    if (Globals.sleepTimer) {
        const elapsed = Date.now() - Globals.sleepTimer;
        const totalDuration = 2000; // total duration of sleep/freeze
        const fadeTime = 500; // 500ms fade in, 500ms fade out

        if (elapsed < totalDuration) {
            let alpha = 0;
            if (elapsed < fadeTime) {
                alpha = elapsed / fadeTime; // Fade in
            } else if (elapsed > totalDuration - fadeTime) {
                alpha = 1 - ((elapsed - (totalDuration - fadeTime)) / fadeTime); // Fade out
            } else {
                alpha = 1; // Solid black in middle
            }
            Globals.ctx.save();
            Globals.ctx.fillStyle = `rgba(0, 0, 0, ${alpha})`;
            Globals.ctx.fillRect(0, 0, Globals.canvas.width, Globals.canvas.height);
            // Draw a Zzz sleeping text
            if (alpha > 0.3) {
                Globals.ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
                Globals.ctx.font = "bold 40px monospace";
                Globals.ctx.textAlign = "center";
                Globals.ctx.fillText("Zzz...", Globals.canvas.width / 2, Globals.canvas.height / 2);
            }
            Globals.ctx.restore();
        } else {
            Globals.sleepTimer = 0; // End the sleep effect
        }
    }

    drawDebugLogs();
    requestAnimationFrame(nextFrame);
}

// The game logic moves things a fixed amount per update (e.g. player.speed pixels), so
// update() must run at a fixed 60 times a second. Otherwise a 120Hz screen plays at double
// speed. Drawing still happens every screen refresh.
const UPDATE_STEP_MS = 1000 / 60;
const MAX_UPDATES_PER_FRAME = 5; // after a long pause (tab hidden), don't fast-forward
let lastFrameTime = null;
let updateBacklog = 0;

function nextFrame(now) {
    if (lastFrameTime === null) lastFrameTime = now;
    updateBacklog += Math.min(now - lastFrameTime, UPDATE_STEP_MS * MAX_UPDATES_PER_FRAME);
    lastFrameTime = now;
    // 1ms slack so a 60Hz screen (frames of ~16.6ms with jitter) gets exactly one update per frame
    let updates = 0;
    while (updateBacklog >= UPDATE_STEP_MS - 1 && updates < MAX_UPDATES_PER_FRAME) {
        update();
        updateBacklog -= UPDATE_STEP_MS;
        updates++;
    }
    draw();
}

export function drawPortal(overrideColor = null) {
    // Only draw if active
    if (!Globals.portal.active) return;
    drawInactivePortal(Globals.portal.x, Globals.portal.y, overrideColor || Globals.portal.color || 'purple');
}

export function drawInactivePortal(x, y, colorMode = 'purple') {
    const time = Date.now() / 500;

    Globals.ctx.save();
    Globals.ctx.translate(x, y);

    // Determine Colors based on Room (Matrix Room = Green/Used)
    let mainColor = "#8e44ad"; // Default Purple
    let glowColor = "#8e44ad";
    let swirlColor = "#ffffff";

    if (colorMode === 'green') {
        mainColor = "#2ecc71"; // Matrix Green
        glowColor = "#00ff00"; // Bright Green
        swirlColor = "#aaffaa"; // Light Green Swirl
    }

    // Outer glow
    Globals.ctx.shadowBlur = 20;
    Globals.ctx.shadowColor = glowColor;

    // Portal shape
    Globals.ctx.fillStyle = mainColor;
    Globals.ctx.beginPath();
    Globals.ctx.ellipse(0, 0, 50, 70, 0, 0, Math.PI * 2);
    Globals.ctx.fill();

    // Swirl effect
    Globals.ctx.strokeStyle = swirlColor;
    Globals.ctx.lineWidth = 3;
    Globals.ctx.beginPath();
    Globals.ctx.ellipse(0, 0, 50 + Math.sin(time) * 5, 70 + Math.cos(time) * 5, time, 0, Math.PI * 2);
    Globals.ctx.stroke();

    Globals.ctx.restore();
}

export function drawSwitch(cx = Globals.canvas.width / 2, cy = Globals.canvas.height / 2, size = 40) {


    Globals.ctx.save();
    boxSides(Globals.ctx, cx - size / 2, cy - size / 2, size, size, "#9b59b6", 10);
    Globals.ctx.fillStyle = "#9b59b6"; // Purple
    Globals.ctx.fillRect(cx - size / 2, cy - size / 2, size, size);

    // Optional: Add a border or inner detail to look like a switch plate
    Globals.ctx.strokeStyle = "#8e44ad";
    Globals.ctx.lineWidth = 4;
    Globals.ctx.strokeRect(cx - size / 2, cy - size / 2, size, size);

    Globals.ctx.restore();
}

export function drawBossSwitch() {
    if (!Globals.roomData.isBoss) return;
    if (Globals.roomData._type === 'matrix' || Globals.roomData.name === "Guns Lots of Guns") return;
    drawSwitch()
}

export function drawStartRoomObjects() {
    // Check if we are in Start Room
    if (isStartRoom()) {

    }
}

export function drawInactiveRoomPortals() {
    if (Globals.roomData.inactivePortal) {
        drawInactivePortal(Globals.canvas.width / 2, Globals.canvas.height / 2, 'green');
    }
}

export function drawHomeRoomObjects() {
    if (Globals.roomData.type !== 'home' && Globals.roomData._type !== 'home') return;

    Globals.ctx.save();

    // With the 3D glasses on, the furniture has sides
    boxSides(Globals.ctx, 50, 50, 80, 140, "#34495e");
    drawSides(Globals.ctx, c => c.arc(300, 200, 45, 0, Math.PI * 2), "#8e44ad");
    boxSides(Globals.ctx, 260, -20, 120, 60, "#34495e");
    drawSides(Globals.ctx, c => c.ellipse(100, 320, 25, 20, 0, 0, Math.PI * 2), "#ffb6c1");

    // Draw Bed (Top Left)
    Globals.ctx.fillStyle = "#34495e"; // Bed Frame
    Globals.ctx.fillRect(50, 50, 80, 140);
    Globals.ctx.fillStyle = "#ecf0f1"; // Mattress/Sheets
    Globals.ctx.fillRect(55, 80, 70, 105);
    Globals.ctx.fillStyle = "#bdc3c7"; // Pillow
    Globals.ctx.fillRect(60, 55, 60, 20);

    // Draw Table (Center right)
    Globals.ctx.fillStyle = "#8e44ad"; // Table top
    Globals.ctx.beginPath();
    Globals.ctx.arc(300, 200, 45, 0, Math.PI * 2);
    Globals.ctx.fill();
    Globals.ctx.lineWidth = 4;
    Globals.ctx.strokeStyle = "#9b59b6";
    Globals.ctx.stroke();

    // Draw TV (Top Right)
    Globals.ctx.fillStyle = "#2c3e50"; // TV Stand
    Globals.ctx.fillRect(270, 40, 100, 20);
    Globals.ctx.fillStyle = "#34495e"; // TV Border
    Globals.ctx.fillRect(280, 30, 80, 10);
    Globals.ctx.fillRect(260, -20, 120, 60);
    Globals.ctx.fillStyle = "#111"; // Screen
    Globals.ctx.fillRect(265, -15, 110, 50);

    // TV Static/Glow
    Globals.ctx.fillStyle = "rgba(41, 128, 185, 0.4)";
    Globals.ctx.fillRect(265, -15, 110, 50);
    if (Math.random() > 0.8) {
        Globals.ctx.fillStyle = "rgba(255, 255, 255, 0.1)";
        for (let i = 0; i < 5; i++) {
            Globals.ctx.fillRect(265, -15 + Math.random() * 45, 110, 2);
        }
    }

    // Draw Piggy Bank (Bottom Left)
    const px = 100, py = 320;

    // Body (Pink ellipse)
    Globals.ctx.fillStyle = "#ffb6c1"; // light pink
    Globals.ctx.beginPath();
    Globals.ctx.ellipse(px, py, 25, 20, 0, 0, Math.PI * 2);
    Globals.ctx.fill();
    Globals.ctx.lineWidth = 2;
    Globals.ctx.strokeStyle = "#ff69b4"; // hot pink border
    Globals.ctx.stroke();

    // Snout
    Globals.ctx.fillStyle = "#ffc0cb"; // slightly different pink
    Globals.ctx.beginPath();
    Globals.ctx.ellipse(px + 23, py, 8, 12, 0, 0, Math.PI * 2);
    Globals.ctx.fill();
    Globals.ctx.stroke();

    // Eye
    Globals.ctx.fillStyle = "#2c3e50";
    Globals.ctx.beginPath();
    Globals.ctx.arc(px + 12, py - 5, 2, 0, Math.PI * 2);
    Globals.ctx.fill();

    // Coin Slot
    Globals.ctx.fillStyle = "#34495e";
    Globals.ctx.fillRect(px - 5, py - 15, 10, 3);

    // Legs
    Globals.ctx.fillStyle = "#ff69b4";
    Globals.ctx.fillRect(px - 15, py + 15, 6, 8);
    Globals.ctx.fillRect(px + 5, py + 15, 6, 8);

    // Tail (Curly)
    Globals.ctx.beginPath();
    Globals.ctx.arc(px - 25, py - 5, 4, 0, Math.PI);
    Globals.ctx.stroke();

    // Proximity Prompts
    const pbDist = Math.hypot(Globals.player.x - px, Globals.player.y - py);
    if (pbDist < 60) {
        Globals.ctx.fillStyle = "white";
        Globals.ctx.font = "14px monospace";
        Globals.ctx.textAlign = "center";
        Globals.ctx.fillText(keyText("Press Space to open bank"), px, py - 40);
    }

    // Bed is x:50-130, y:50-190. Expand box by ~30px for interaction
    const nearBed = Globals.player.x > 20 && Globals.player.x < 160 && Globals.player.y > 20 && Globals.player.y < 220;

    if (nearBed) {
        Globals.ctx.fillStyle = "white";
        Globals.ctx.font = "14px monospace";
        Globals.ctx.textAlign = "center";

        if (Globals.usedBed) {
            Globals.ctx.fillStyle = "red";
            Globals.ctx.fillText("Already rested today", 90, 40);
        } else if (Globals.player.hp >= Globals.player.maxHp) {
            Globals.ctx.fillStyle = "red";
            Globals.ctx.fillText("Player well rested", 90, 40);
        } else {
            Globals.ctx.fillText(keyText("Press Space to sleep"), 90, 40);
        }
    }

    Globals.ctx.restore();
}

export function drawShake() {
    const now = Date.now();
    // 1. --- SHAKE ---
    if (Globals.screenShake.power > 0 && now < Globals.screenShake.endAt) {
        Globals.ctx.save();
        let s = Globals.screenShake.power * ((Globals.screenShake.endAt - now) / 180);

        // TELEPORT GLITCH BOOST
        if (Globals.screenShake.teleport) {
            s *= 3; // Super Shake
            // Random Color Flash (Digital Artifact)
            const color = Math.random() > 0.5 ? "cyan" : "magenta";
            Globals.ctx.fillStyle = color;
            Globals.ctx.globalAlpha = 0.2;
            Globals.ctx.fillRect(0, 0, Globals.canvas.width, Globals.canvas.height);
            Globals.ctx.globalAlpha = 1.0;
        }

        Globals.ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
    else {
        // Reset Logic when shake ends
        if (Globals.screenShake.power > 0) {
            Globals.screenShake.power = 0;
            Globals.screenShake.teleport = 0;
        }
    }
}

export function drawDoors() {
    const roomLocked = isRoomLocked();
    const doors = Globals.roomData.doors || {};
    Object.entries(doors).forEach(([dir, door]) => {
        if (!door.active) return;

        let color = "#222"; // default open

        let isHidden = false;

        if (door.hidden) {
            isHidden = true;
        } else if (roomLocked && !door.forcedOpen) {
            color = "#c0392b"; // red if locked by enemies
        } else if (door.locked) {
            color = "#f1c40f"; // yellow if locked by key
        }

        const dx = door.x ?? Globals.canvas.width / 2, dy = door.y ?? Globals.canvas.height / 2;
        const s = Globals.roomShrinkSize || 0;

        if (!isHidden) {
            const left = dir === 'left' ? s : dir === 'right' ? Globals.canvas.width - DOOR_THICKNESS - s : dx - DOOR_SIZE / 2;
            const top = dir === 'top' ? s : dir === 'bottom' ? Globals.canvas.height - DOOR_THICKNESS - s : dy - DOOR_SIZE / 2;
            drawDoorSides(dir, left, top, color, color === "#222");
            Globals.ctx.fillStyle = color;
            if (dir === 'top') Globals.ctx.fillRect(dx - DOOR_SIZE / 2, 0 + s, DOOR_SIZE, DOOR_THICKNESS);
            if (dir === 'bottom') Globals.ctx.fillRect(dx - DOOR_SIZE / 2, Globals.canvas.height - DOOR_THICKNESS - s, DOOR_SIZE, DOOR_THICKNESS);
            if (dir === 'left') Globals.ctx.fillRect(0 + s, dy - DOOR_SIZE / 2, DOOR_THICKNESS, DOOR_SIZE);
            if (dir === 'right') Globals.ctx.fillRect(Globals.canvas.width - DOOR_THICKNESS - s, dy - DOOR_SIZE / 2, DOOR_THICKNESS, DOOR_SIZE);
        }

        // Draw Hitbox Overlay when debug window is active
        if (DEBUG_FLAGS.WINDOW && doorOutlinesOn()) {
            Globals.ctx.save();
            // User requested: "how when debug is on we draw paurple line... i want the same for secret doors"
            // We use purple (#8e44ad) for secret doors and magenta for standard doors
            Globals.ctx.strokeStyle = isHidden ? "#8e44ad" : "magenta";
            if (isHidden) {
                Globals.ctx.setLineDash([5, 5]); // Dashed line to further indicate hidden status in debug mode
            }
            Globals.ctx.lineWidth = 2;
            const doorRangeW = DOOR_REACH; // to either side of the door's middle
            const doorRangeH = 45; // BOUNDARY (20) + TOLERANCE (25)

            if (dir === 'top') Globals.ctx.strokeRect(dx - doorRangeW, 0, doorRangeW * 2, doorRangeH);
            if (dir === 'bottom') Globals.ctx.strokeRect(dx - doorRangeW, Globals.canvas.height - doorRangeH, doorRangeW * 2, doorRangeH);
            if (dir === 'left') Globals.ctx.strokeRect(0, dy - doorRangeW, doorRangeH, doorRangeW * 2);
            if (dir === 'right') Globals.ctx.strokeRect(Globals.canvas.width - doorRangeH, dy - doorRangeW, doorRangeH, doorRangeW * 2);

            Globals.ctx.restore();
        }

    });
}

// --- GHOST EFFECT ---
export function drawGhostBorder() {
    const w = Globals.canvas.width;
    const h = Globals.canvas.height;

    // Flickering Red Overlay
    Globals.ctx.fillStyle = `rgba(255, 0, 0, ${Math.random() * 0.1})`;
    Globals.ctx.fillRect(0, 0, w, h);

    // Draw "Creepy Particles" rising from borders
    Globals.ctx.fillStyle = `rgba(180, 0, 0, ${Math.random() * 0.5 + 0.5})`;
    for (let i = 0; i < 40; i++) {
        const x = Math.random() * w;
        const y = Math.random() * h;
        const size = Math.random() * 6 + 2;

        // Only on edges (frame)
        if (x < 60 || x > w - 60 || y < 60 || y > h - 60) {
            Globals.ctx.fillRect(x, y, size, size);
        }
    }
}

// The walls closing in: not plain black, but a dark void with slow drifting hazard stripes, shading that gets
// deeper away from the room, and a glowing edge that pulses where it meets the floor (and throws sparks).
// Red when the ghost is doing it, purple when it's the room's own twist.
const voidSparks = [];
function drawShrinkVoid(ctx, s, w, h) {
    const now = Date.now(), ghost = (Globals.enemies || []).some(e => e.type === 'ghost' && !e.isDead);
    const [r, g, b] = ghost ? [231, 76, 60] : [155, 89, 182];
    const rgba = a => `rgba(${r},${g},${b},${a})`;
    ctx.save();
    // The four bands, as one shape
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(s, s, w - 2 * s, h - 2 * s);
    ctx.fillStyle = '#07060b';
    ctx.fill('evenodd');
    ctx.clip('evenodd');
    // Drifting stripes
    ctx.strokeStyle = rgba(0.13);
    ctx.lineWidth = 14;
    const gap = 46, shift = (now / 40) % gap;
    ctx.beginPath();
    for (let x = -h + shift; x < w + h; x += gap) { ctx.moveTo(x, 0); ctx.lineTo(x + h, h); }
    ctx.stroke();
    // Shading: darker further from the room
    const shade = (x0, y0, x1, y1) => {
        const gr = ctx.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, rgba(0.28)); gr.addColorStop(1, 'rgba(0,0,0,0.6)');
        return gr;
    };
    ctx.fillStyle = shade(0, s, 0, 0); ctx.fillRect(0, 0, w, s);
    ctx.fillStyle = shade(0, h - s, 0, h); ctx.fillRect(0, h - s, w, s);
    ctx.fillStyle = shade(s, 0, 0, 0); ctx.fillRect(0, s, s, h - 2 * s);
    ctx.fillStyle = shade(w - s, 0, w, 0); ctx.fillRect(w - s, s, s, h - 2 * s);
    ctx.restore();
    // The glowing edge
    const pulse = 0.55 + 0.45 * Math.sin(now / 160);
    ctx.save();
    ctx.shadowColor = rgba(0.9);
    ctx.shadowBlur = 14 + 10 * pulse;
    ctx.strokeStyle = rgba(0.55 + 0.4 * pulse);
    ctx.lineWidth = 3;
    ctx.strokeRect(s, s, w - 2 * s, h - 2 * s);
    ctx.restore();
    // Sparks off the edge
    if (Math.random() < 0.5) {
        const side = Math.floor(Math.random() * 4), t = Math.random();
        const [x, y, vx, vy] = [[s + t * (w - 2 * s), s, 0, 1], [s + t * (w - 2 * s), h - s, 0, -1], [s, s + t * (h - 2 * s), 1, 0], [w - s, s + t * (h - 2 * s), -1, 0]][side];
        voidSparks.push({ x, y, vx: vx * (1 + Math.random() * 2) + (Math.random() - 0.5), vy: vy * (1 + Math.random() * 2) + (Math.random() - 0.5), life: 1 });
    }
    ctx.save();
    for (let i = voidSparks.length - 1; i >= 0; i--) {
        const p = voidSparks[i];
        p.x += p.vx; p.y += p.vy; p.life -= 0.04;
        if (p.life <= 0) { voidSparks.splice(i, 1); continue; }
        ctx.fillStyle = rgba(p.life);
        ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    ctx.restore();
}
