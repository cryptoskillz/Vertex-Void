Spec: `game.md` · Status: [ ] to do · [x] done

## Test seeds
- 133262
- 709726
- 415303 (home room can be bombed into)

---

## Bugs: To Check
- [ ] WATCH (re-check if seen again): left-door key prompt seemed to fire a few pixels to the right of the door. Not reproduced on 16 Dec: all four doors unlock from the same spot (x=20 left vs x=780 right). Note the left door's "Press SPACE" / "Need Key" label is drawn 120px to the right of the player on purpose so it stays on screen, which may be what was seen. Also fixed the use range ignoring shrinking walls. If it happens again, note the room/seed and how you approached the door.

## Playthrough feedback (18 Dec)
The player is the bad guy and the bosses are the good guys. This is revealed slowly, mostly through the trophy room, so the narration only hints at it. The end credits already call you a psychopath.
- [x] Narrator interaction: the Keeper answers what the player says, at least in the first few intro levels (Level 4: "They talk a lot." / "I should silence them!" / "Nothing changes.").
- [x] The narrator speaks like Ummon in Dan Simmons' *The Fall of Hyperion* (riddles, questions answered with questions), which also helps hide that the Keeper is the ghost: your wife. All the narration is rewritten: riddles, the odd slip about her, and a THWACK! before a piece of advice (the screen jumps and it cracks).
- [x] First boss runs away scared: that was the point, it teaches you are the bad guy from the start. Its leap is gone and touching it never hurts you (`harmless`); the leap waits in `miniGameMoves` for a mini game.
- [ ] Mini game with the first boss's leap.
- [x] Restart is now Replay Level (it kept being pressed by mistake). New Run starts at level 4 once the intros are beaten.
- [x] No special levels back to back: The Elder Warden (Halo, the Elder Warden, who copies your gun; plain Halo doesn't), Twist of Fate and Echoes go between them. Boss room 7 is the Ghost Break.
- [x] Deja vu: in the maze you're pleased to kill them all again, and the Keeper answers (KWATZ!).
- [x] The action key fires the way you face when there's nothing to use.
- [ ] Bomb-me floor tiles: give them a hint (a cracked look) so you know to bomb them.
- [x] Second boss is mad you killed his brother (the first boss), so his charge makes sense. The Keeper says so when you walk into his room.
- [x] Loading is a little slow in the browser (https://vertexvoid.cryptoskillz.com/). game.html now fetches every module and the first JSON files at once instead of one after another, and the `?t=` cache busting is gone, so the browser can use what it has.
- [x] Room transitions: you saw the old room for a moment when you died and restarted. A black curtain now drops at once and lifts onto the new room, and each door fades the next room in.
- [x] Pits look like holes now: a chipped rim, walls dropping into the dark, and a faint glow far below.

## Phase 0: Bugs & fixes (done 16 Dec 2026)
- [x] Undefined names found by a lint pass: all fixed, lint is clean. Real crashes among them: `gameWon()` (beating the game), re-entering a haunted room, the random-grunt fallback, and the reload bar in drawPlayer. `gun`/`player` in initGame only "worked" because the page has an element with id="gun"; that dead duplicate of startGame's ammo setup was removed. God mode now also blocks damage in takeDamage.
- [x] N/R pressed while a level was still loading were ignored (initGame drops calls during a load), and the game-over overlay could stay up after play resumed. newRun/restartGame now wait for the load, and entering play always hides the overlay. Test helper waits for the game to settle.
- [x] Some levels couldn't be completed because the shop needed a key: the shop could be placed on the golden path (about 13% of Level 4 maps). It's now always off the path. Covered by `tests/level.spec.js`.
- [x] Why do we use `gunType` when there is a `Globals.gun` element? Done: `Globals.gun` / `Globals.bomb` are now the only source of truth, the id comes from their `location`, and the loadout is saved under one key plus one checkpoint key by `Persistence.js` (old saves are migrated).
- [x] Modifiers carry over between levels (tested 4→5 and through the welcome screen). (Was `startGame` wiping `gunType`/`bombType`; that field is gone now.)
- [x] Gun modifiers are lost on level complete, but come back on restart if you pick the gun up again. (Couldn't reproduce after the fixes above; recheck.)
- [x] Dropped guns and bombs keep their modifiers.
- [x] 360 name mismatch: dropped guns and bombs keep their real name ("360 gun").
- [x] Level transition: the last screen flashed before the welcome screen. The loading cover now shows straight away.
- [x] Ghost exclusion checks use one helper (boss, shop, home, matrix, start).
- [x] JSON typos fixed: `remoteDetonate` (old saves still work), `availablerooms`, `secretrooms`, `manifest.json` x3. `json/rooms/special/manifest.json` was empty.
- [x] `game.html` title is now "Vertex Void".
- [x] Tests rewritten for the module code; `npm test` runs Playwright (27 tests).
- [x] Removed `json/rewards/unlocks/roomsnotused/` (it was an exact copy of `game/rooms/`).

## Phase 1: Levels 0–10 (main path)
- Level 0: just a portal ✅
- Level 1: The Beginning (one room and a portal) ✅
- Level 2: Tooling Up, first boss ✅
- Level 3: It Begins (For Real), second boss ✅
- Level 4: Sokath, His Eyes Uncovered (first enemies, real start of the game), third boss ✅
- Level 5: Oh My God, Level 5, fourth boss ✅
- [x] Level 6: golden-path maze ("7-4"). A wrong door takes you back to the start room, so only the perfect path reaches the boss. The minimap trail stays yellow while you are right, and the end pays a bonus. Music: `74.mp3`, rendered from `74.IT`.
- [x] Level 7: Ghost chase. She follows you through every door and gets faster; no boss, and no short route to the exit.
- [x] Level 8: Crazy rooms: every room has a twist (backwards, shrink, squeeze, large, rotate, spiral, dizzy, wobble, wave).
- [ ] Level 8: scroll rooms (moved to Phase 2).
- [x] Level 9: Boss rush: every boss in turn. `bossKilled` waits for the last one.
- [x] Level 10: a few hard rooms, then the final boss. Clearing it unlocks Permanence Mode.
- [x] New level with a room twist boss. (Twist of Fate, level file 12, between the Ghost Chase and Crazy Rooms: Vertigo, the Room Twister)
- [x] New level for Echo Snr (boss11), before the Boss Rush. (Echoes, level file 13, between Crazy Rooms and the Boss Rush; he's still in the Boss Rush too)
- [x] Permanence Mode, light version: a switch on the welcome screen, tougher enemies, gun modifiers for red shards in the upgrade room.
- [ ] Permanence Mode: flesh it out (more modifiers, levels of difficulty).
- [x] Move the ending: boss6 leads to Level 7, boss10 ends the game, `levelCount` is 10.
- [x] Final boss: Transformer (shoot off the limbs, then it charges).
- [x] Narration: a `narration` block per level JSON plus `json/narration/events.json`.
- [ ] Narration: the pacifist ending lines are in the file but nothing plays them until Phase 4.

## Phase 2: Bosses, special rooms and room layouts
Comes before the ghost and the secret ending. The ideas below are a starting list, to be picked from.

**1. More varied bosses.** The Transformer sets the bar: parts to shoot off, then a second phase. Bosses 2 to 6 are still one shape that follows you or runs away.
- [x] Shared boss tools in JSON (`Bosses.js`): phases at set health, attack patterns with a warning before each one, and parts (reuse the Transformer's limbs).
- [x] Boss 2 (first boss): leaps at a marked spot, then is dazed and safe to shove.
- [x] Boss 3 (the brother): charges, and is stunned when it hits a wall.
- [x] Boss 4: splits into smaller copies as it loses health, and poops bombs. Shoot one to set it off under them.
- [x] Boss 5 (The Guardian): shield pieces circle it; break a gap to hurt it.
- [x] Boss 6 (Deja Vu): runs along the path you just took, then leaves copies of itself and only one is real.
- [x] Boss 8 (The Keystone): has a BIG GUN whose shells blow holes in the floor, more of them as it weakens. Shoot the gun off and it leaps and charges instead.
- [x] Mini bosses on later levels (8 and 10): each level has two possible ones, and the seed picks which one you get and which room it is in.
- [x] Boss rush (Level 9) uses the new versions, with a check that it is still beatable in one go.

**2. More special rooms.** Built so far: backwards, shrink (was squeeze), squeeze (snaps in and springs back), large, rotate, spiral, dizzy, wobble, wave, rush, dark, ice, wind. (Wrap was a room twist, then became the Wall Wrap gun upgrade: too good as a room.)
- [x] Make % of rooms in a level special: I am seeing too many reverse controls. `modifierChance` is now the share of a level's rooms that get a twist, and the types are dealt from a shuffled deck, so each comes up once before any comes up twice.
- [x] Make sure at least one special room is on each level. Any type, none favoured. `minModifiers` (1 in `game.json`) and a default list of every type. Levels 1 to 3 and the boss rush have no rooms with enemies, so they have none. Rotate, spiral and dizzy are on Level 10 now too, and the ghost chase leaves out the ones that close the walls.
- [x] Dark: you only see a circle around you; shots light the way.
- [x] Ice: you keep sliding.
- [x] Wind: everything, bullets included, drifts one way.
- [x] Wrap: leave one side, come back on the other (bullets too, once). Now the Wall Wrap gun upgrade instead; Lost is Dark + Wind.
- [x] Mirror: a copy of you moves the opposite way, and it can be hit too.
- [x] Scroll: extra-large room you scroll through (also the missing Level 8 room).
- [x] Mixed twists: pairs that work together, like spiral.

**3. More room types and layouts.** Use the ideas that make The Binding of Isaac's rooms work, with our own rooms, not copies of its layouts.
- [x] Rooms on a tile grid, so obstacles line up and make readable shapes.
- [x] Layout and enemies designed together (a turret behind a pit, a tank in a corridor) instead of a random layout under random enemies.
- [x] Many small hand-made rooms per difficulty, each mirrored or flipped for variety. First target: 30.
- [x] New room shapes: narrow corridor, tall, wide, double-size, L.
- [x] Things to find in a room: a pickup behind crates or across a pit, worth a bomb or a risk. (Across spikes rather than a pit, since a pit can't be crossed.)
- [x] New room types: challenge room (optional, better loot), item room (one choice of two), sacrifice room (health for loot).
- [x] Every layout is checked by a test: each door can reach every other door, and no enemy starts inside an obstacle.
- [x] Room editor: snap to grid, mirror and flip.

**4. Bigger rooms that fit the screen.** Most rooms are 800x600 and some are 400 wide, so on a large screen the room is a small box in the middle.
- [x] Rooms bigger in general, with the size worked out from the screen.
- [x] Decide how: scale the picture up, make the room itself larger, or both. A larger room also changes difficulty (enemy speed, bullet range, speedy timer), and a seed should still give the same run on every screen. (Both: rooms are 1280x720 in the game everywhere, the picture scales to fit.)
- [x] Still fits on a small laptop screen, and resizes with the window.

**5. A nicer UI that builds itself.** The screen arranges itself around what you have unlocked.
- [x] Only show what you have: no keys, bombs, ammo or shards line until you first get one, and no SPEEDY or GHOST timer until it is in use (`HUD.js`).
- [x] The layout closes up and re-centres as each piece unlocks, with a short "new piece" moment when one arrives.
- [x] One look for the stats box, timers, streaks and minimap, sitting next to the room: the stats card and minimap on its left, timers and streaks in one row above it.
- [x] Icons and bars for health, ammo, keys and bombs instead of lines of text.
- [x] Keep the debug menu and buttons apart from the game UI: hidden until the ` key or the DEBUG button, and it remembers your choice.
- [x] No text selection on the game page (Cmd+A no longer highlights the HUD).
- [x] Without the ghost timer unlocked, the Keeper asks "how long has it been?" when the ghost turns up.

## Phase 3: Ghost & secret ending
- [x] End of the boss rush: the ghost mocks you until you hit the switch (stand on it or shoot it). The portal opens, she runs from it ("not that door. not yet!"), and the Keeper wonders aloud where she would go if she went through. The first clue to the secret ending (boss rush room JSON `finale`, `RushFinale.js`).
- [ ] Ghost trap: buy it (10k red shards) → catch the ghost (5 seconds) → push it to the Level 10 portal → release it → second portal to the Ghost Realm. Trap timer upgrade. (The item data exists; the behaviour doesn't.)
- [ ] Alternative: kill the ghost → equip the ghost gun → trophy room → portal to the Ghost Realm.
- [ ] Ghost Realm level: everyone you killed; the reveal.
- [ ] Push/kick for objects and items (currently only bombs can be kicked).
- [x] Ghost rooms: now and then (10% by default) the ghost brings a room modifier in with her (rotate, wobble, wave, backwards, dizzy). It goes when she does (level or game JSON `ghost.modifierChance`, `ghost.modifiers`).
- [ ] Ghost avoids the matrix, home, start and boss rooms ("what is she scared of?").
- [ ] Ghost won't enter a room with an indestructible enemy.
- [ ] Ghost respawns fully healed if you get too far away (hard to kill; you coax her to chase you).
- [ ] Ghost and non-solid enemies pass through bombs (no explosion) and solid objects/enemies.
- [ ] Bomb dropped inside the ghost: her eating you doesn't explode it (maybe the kick fires).
- [ ] Backtracking through several rooms shows several ghosts. Ghost position should update based on her speed when you re-enter.
- [ ] Add back the old Ghost Gun.
- [ ] Add the ghost to the welcome screen.

## Phase 4: Pacifist route
- [x] Groundwork: a lock switch in every room that locks its doors. It goes down with a clunk as the doors lock and pops up when the room is beaten (room JSON `lockSwitch`, or a switch with action `lock`).
- [x] Lock switch escape (20 Dec, `Escape.js`): step on the red switch and 3 to 5 amber switches pop up one at a time; hit them all and the doors open. Enemies that can walk out run off; turrets and enemies boxed in by pits or walls power down. No kill, no bonuses, but the room's drops still come. In puzzle rooms it only rises once the puzzle can't be done. It never beats the ghost's lock.
- [x] Boss rooms (Pip and Bran too): with no gun and no bomb the switch shows; its chain sends the boss off and opens the portal (the boss isn't beaten).
- [x] Pacifist streak, with a HUD unlock and a bonus. An enemy that runs into you and dies doesn't end it.
- [x] Beating (or escaping) Pip drops the peashooter and a bomb to take or leave; the Keeper notices what you leave, and mocks gun modifiers picked up with no gun. A portal carries exactly what you had.
- [x] Finish the game without killing anyone (no gun or bomb kill since the run began) and escape the last boss: the pacifier (a gun that does nothing) and the pacifier bomb (a surprise: confetti and hearts, hurts no one, still breaks crates) are on the floor, unlocked for good. The Keeper: "wow. a nice gun.", then a THWACK the first time you fire it or set the confetti off.
- [x] Enemies that run off keep what they carry. In the maze, a room you escaped stays escaped: come back after it fills up and they run off again.

## Rooms & level generation
- [x] Room variety (Dec 2026): hardness-weighted picks that ramp with depth and avoid repeats, size variants (`sizes` / level `roomSizes`), obstacles (wall, crate, pit, spike) with layout presets (level `layouts`, `layoutChance`), and the room editor draws obstacles and loads every room folder. Levels 1–3 left plain.
- [x] Rewards fair for hardness (Dec 2026): hardness ladder for room-clear drops, bonuses sized by the streak's hardness, speedy timer from enemy health, key bonus fixed (read the wrong key), editor reward preview. Room hardness re-rated from enemy stats.
- [x] Puzzle rooms (Dec 2026, `Puzzles.js`, `json/rooms/puzzle/`): switches in order (some shootable, some hidden), Simon says, weight pads, push blocks (fill pits, stop on pads, reset plate), heavy pads, conveyors, target practice, a claw machine, lights out, and a mirror room where only your reflection can press one pad. Doors stay shut until it's done; done once per room per level. Kill the room's enemies inside the speedy time and the puzzle is skipped (speed runs). The ghost waits while you think. The Keeper hates them. Levels 4, 5, 8, 9, 10 (`puzzleRooms`: rooms, chance, max).
- [ ] Puzzle rooms next: room editor tools for puzzle parts; puzzle rooms in the pacifist route; more rooms that mix parts (pads + targets, belts + switches).
- [ ] Fast bullets as a room modifier. (Dark rooms are in Phase 2.)
- [ ] Shop room can spawn a locked door as the only way to the boss. There should always be a keyless route; otherwise spawn a key in the start room as a hint.
- [ ] Generate levels from `maxRooms` (plus player modifiers) instead of a static room list. (`minHardness`/`maxHardness` filtering is built.)
- [ ] Max special rooms per level (attribute).
- [x] Gauntlet enemy: a spawn pad that makes enemies on a timer until you destroy it (`json/enemies/gauntlet.json`). Goes in any room.
- [ ] Special rooms:
  - [x] Rush room: waves of enemies, doors locked until the last wave is dead (room JSON `rush`, see `RushWaves.js`).
  - [x] Dark, ice, wind and wrap (Phase 2). Mirror, scroll and the mixed twists (blizzard, seasick, lost, funhouse) came later.
  - [x] Large: you grow the longer you stay, up to just fitting the gaps, and shrink back when it's cleared (room JSON `modifier`).
  - [x] Squeeze (same as Small, room JSON `modifier`): the room shrinks the longer you stay; if you don't kill everything before it reaches nothing, you die.
  - [x] Rotate: rotates while you're inside (room JSON `modifier`).
  - [x] Spiral: the room turns while the walls close in (room JSON `modifier`).
  - [x] Wobble: the room sways slightly (Levels 5, 6, 8 and 10).
  - [x] Wave: the whole room ripples like a cosine wave (Levels 5, 6, 8 and 10).
  - [x] Dizzy: the room turns and the controls turn with it. In the other turning rooms the controls match the screen.
  - [x] Backwards: reversed controls (room JSON `modifier`, see `RoomModifiers.js`).
  - [x] Secret: random, hidden behind walls, not on the golden path (a level's `secretrooms`; `json/rooms/secret/stash`). A bomb shows the door, a key opens it.
  - [ ] Rotating room (Chris, 20 Dec): the room turns as you move. Walk left and it tilts/rotates left, and so on. Could become a gravity puzzle (blocks, items or the player slide or fall the way the room tilts). Unlike Rotate, which turns on its own, this one turns with you.
- [ ] Maybe require Space to enter special rooms.

## Gameplay & mechanics
- [ ] "Can go through bullets" modifier.
- [ ] Bullet time.
- [ ] Drop chances scale with player modifiers. (Scaling with room hardness is built.)
- [ ] Global gun/bomb modifiers as unlockables.
- [ ] Luck: affects bonus room, secret room and item drop chances.
- [ ] Iron Man Mode: one hit and you're dead, all modifiers reset (requires a save first).
- [ ] Triangle/player rotation: point the way you're moving.
- [ ] Blur effect when player speed is over 2× the starting speed.

## Upgrades
- [x] Upgrade room perks, bought with red shards (`Perks.js`): Starting Gun and Starting Bomb (waiting in the first room of every run), More Red Shards, More Green Shards, Second Chance, Shop Discount, Lucky, Magnet, and Can't Be Confused (backwards rooms keep your controls the right way round).
- [ ] "Turrets Don't Count": a new unlockable, permanent upgrade. The doors open once the enemies are killed; turrets left standing don't keep them shut.
- [ ] Start with shield.
- [ ] Clear the room (a one-time massive bomb; doesn't work on the ghost).

## Items, guns & bombs
- [ ] Only drop unlocked items.
- [ ] Epic rarity.
- [ ] Food items that make you bigger.
- [ ] Item ideas: `speed+`, `luck+`, `randomstat+`, kick bombs, `fps` item (special item is `game.json`).
- [ ] Guns: critical, freeze, angry, cosine, shard gun (earned by pushing 50 items into the portal).
- [ ] Friendship gun: shots make enemies like you for a short time (they stop attacking, maybe follow you or fight other enemies), then it wears off.
- [ ] Bombs: the blast should travel outwards (wave speed) so you can outrun it instead of being hit instantly.
- [ ] Remote bombs: chained explosions go off in sequence, not all at once.
  ```json
  "remoteDenoate": { "active": true, "detonateAll": false, "key": "space" }
  ```

## Enemies & NPCs
- [x] Very big enemies spawn outside the room. (Fixed: every enemy starts with its whole body inside the walls)
- [ ] New mini boss, the Room Master: can use all the room effects (twists, ice, walls closing in and so on). (Vertigo, the Room Twister boss now does most of this: the room resizes with each twist, phase 2 hides him in a little room of four walls, phase 3 brings up pits and spikes. A mini boss version is still to do)
- [ ] Linked pairs: two enemies joined by a wire that hurts you if you touch it. Kill one and the wire goes.
- [x] Stay angry when hit. (`staysAngryWhenHit` in the enemy JSON)
- [ ] Shopkeeper NPC.
- [x] Speech attribute on enemies (entry, boss, death); show text under the enemy, not at the top of the screen. (`"speech": { "entry": [...], "death": [...] }` in the enemy JSON; bubbles sit by the speaker)
- [x] Boss speech events (entry and death). (`boss_entry` and `boss_death` in speech.json)
- [ ] Physics and hit/death sounds in enemy JSON instead of hardcoded. (`knockback` and `shake` are in the JSON already; the sounds are still hardcoded)
- [ ] Turrets/gunners as their own enemy type: fire delay (so turrets stagger), line of sight, range, shoot through enemies, default layouts (tl, c, tr, bl, br, tc, bc). (Turret and gunner variants and a `turret: { x, y }` setting exist; the rest is still to do)
- [ ] Swarm enemies that run away unless there are more than X of them.
- [ ] `canPickUp` flag: enemies steal and use your items and guns.
- [ ] Charisma stat: turns enemies into pets or friends.
- [ ] Random moods: Happy (jumps for joy, heals you if hit), Dazed (runs away), Confused (attacks other enemies).
- [ ] "WITNESS ME" enemies: they flee the room, group up in the boss room, and attack shouting "WITNESS ME". The boss replies "MEDIOCRE".
- [ ] Enemies glance at a secret, then look away. (The ghost already glances at hidden doors; other enemies don't yet)
- [ ] Shapes:
  - Regular: pentagon, heptagon, octagon, nonagon, decagon, parallelogram, rhombus, trapezoid, kite.
  - Irregular: triangle, quadrilateral, pentagon, hexagon, heptagon, octagon, nonagon, decagon.
  - 3D: sphere, cone, box, cube, cylinder, pyramid.

## Player & stats
- [ ] Idle state.
- [ ] Tunable parameters: speed, size, strength, mass, drag, friction, elasticity, bounciness, luck, solid.
- [ ] Shield parameters: hp, maxHp, regenActive, regen, regenTimer.

## UI, polish & sound
- [ ] Game over screen: show what killed you.
- [ ] Achievements: enemies killed, feed the portal.
- [ ] Screens: inventory (unlocked items), stats, player modifiers, unlocks. Keys: `I` inventory, `M` full map, `S` stats.
- [ ] Minimap: full-map button (or items for bigger, massive or fullscreen maps; show boss and secret rooms).
- [ ] Minimap: static enemies turn yellow once the room is clear.
- [ ] Minimap: after the boss is killed, rooms turn red until you walk through them.
- [ ] Sound: a sound per gun, enemy speech by type (yelp, angry), button presses, passing near a secret room.
- [ ] Broken-gun sound when you fire with no bullets.

## Balance
- [ ] Speedy timer: set it for the standard peashooter, and lower it for stronger guns.
- [ ] Portal bonus based on how many items are in the room.

## Editor & debug
- [x] EDIT THIS ROOM button in the debug menu: opens the room you are in, in the room editor, in a new tab.
- [x] Show Doors switch in the debug menu for the door outlines, off by default.
- [ ] Pressing 0 or 9 should toggle the matching debug buttons.
- [ ] Debug editor updates in real time while the game runs.
- [ ] Clicking off the debug window puts focus back on the game.
- [ ] Visual editors: enemy, player, item, object.
- [ ] Look into JSON compressors.

## Backend & persistence
- [ ] Replace `localStorage` with a local DB (SQLite via `sql.js` or `absurd-sql`) that can sync to a server.
- [ ] Store permanent unlocks, permanent modifiers, session and global stats.
- [ ] Speedrun leaderboard: player name, level and time, stored on the server.
- [ ] Speed run pane (Chris, 20 Dec): unlocked the first time you finish the game, under Stats. Shows room times, level times and game time, each against the world record, with live splits like speed run timers (ahead/behind, best splits). Times stored in Cloudflare D1, collected from every production game. Submissions go through our server only: a server key that only production holds, so times can't be posted from anywhere else.
- [ ] Permanent unlocks can be bought with red shards once Permanence Mode is unlocked.

## Engine
- [x] Mobile and touch screen support: `Touch.js`, played sideways. (Gamepad is built: rumble, and with a pad in use no screen names a keyboard key.)
- [ ] `matter.js` physics.

---

## Done
- [x] 18 Dec: 3D glasses: the 360 and geometry gun barrels draw cleanly.
- [x] 18 Dec: A shield pickup always gives a full shield ("SHIELD FULL" if it already is); it shows on the stats card once that is unlocked.
- [x] 18 Dec: Ice rooms have a dark icy blue floor that melts back when the room is beaten.
- [x] 18 Dec: Speedy bonus: the timer stops and glows green, a "SPEEDY!" burst plays, and your best time per room is saved. The best belongs to the room as you played it (template, size, layout and twist), so another copy of a room keeps its own.
- [x] 18 Dec: The narrator takes the maze map back when the level ends.
- [x] 18 Dec: Piggy bank: a button (or C) turns 10 green shards into 1 red.
- [x] 18 Dec: Curve: bullets bend gently, and a range boost always adds range.
- [x] 18 Dec: Max Green Shards +100 really lets you carry 200: the square and triangle kept their caps outside the inventory, and a +100 on a missing cap now adds to the default. Tested for all three players and the upgrade room's permanent version.
- [x] 18 Dec: A picked-up shield was a dark blue ring on a dark floor, so it looked like nothing happened. It is now a light blue glowing bubble that flashes when hit, and the stats card has a shield bar (strength, or BROKEN / RECHARGING).
- [x] 18 Dec: Pause stops the music and Continue brings it back. P while paused only plays the can't-do-it sound.
- [x] 18 Dec: The 21 shop-only modifiers (bullet damage, pierce, crit, wall bounce and the rest, and the max key, bomb and shard items) had no unlock, so bosses never gave them and they never dropped. Each has an unlock now, and joins the drops once unlocked.
- [x] 18 Dec: Room drops never gave the geometry gun or the golden, red and remote bombs, even once unlocked (their unlock ids don't match their file names). They do now, and a drop avoids the gun or bomb you hold and the last 3 drops while there is something else to give.
- [x] 18 Dec: The ghost bomb zoomed and flickered across the room (its friction was above 1). Bomb friction and speed are now capped.
- [x] Portal warning: hitting cancel brought the warning straight back because you were still in the portal. Now you get pushed out.
- [x] 16 Dec: Bomb lost after Level 2 → welcome screen. `initGame`/`startGame` now restore `bombType` from `current_bomb`, the same way guns are restored. Bombs are still not auto-assigned on pickup, so pacifist runs are safe.
- [x] 16 Dec: Home/matrix door key checks were swapped in `updateUse`.
- [x] 16 Dec: `addghostrap`, `addhousekey` and `addmatrixkey` were copies of "Key +1". They're now real items.
- [x] 16 Dec: Ghost name was hardcoded to "Player Snr". It now reads "Miss. Player" from `ghost.json`.
- [x] 16 Dec: `circle.json` started with the house and matrix keys (debug leftover).
