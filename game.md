# Vertex Void — Game Treatment & Spec

> Working spec. Feature backlog lives in `todo.md`; this file says what the game *is*.
> Status tags: **[built]** in the code today · **[partial]** started, not finished · **[planned]** not started.

---

## 1. Pitch

**Vertex Void** is a top-down, twin-stick roguelite shooter made of pure geometry. You are a shape dropped into a black, empty room with nothing: no HUD, no music, no map, not even a menu. Every level you clear unlocks another piece of the game itself (sound, the minimap, shops, guns, the timer, the welcome screen) until, ten levels later, you are playing a complete game.

Along the way it slowly becomes clear that the "enemies" you are gunning down are frightened, innocent people, and that the ghost hunting you through the dungeon is someone you knew very well.

**One-liner:** *A roguelite that builds itself around you, then makes you wonder whether you should have been playing it at all.*

**Pillars**

1. **The game is the reward.** Unlocks are not just items; they are features of the game (UI, audio, rooms, mechanics).
2. **Readable geometry.** Everything is a shape with a colour and a job. No sprites, no clutter.
3. **Quiet guilt.** Enemy dialogue, names and the trophy room build a story the player assembles for themselves.
4. **Secrets everywhere.** Secret rooms, a secret ending, a pacifist route, a debug room that is part of the world.

**Genre references (mechanics, not look):** twin-stick dungeon roguelites with room-by-room floors and shops; demoscene cracktro presentation; meta-commentary games where the player's role is questioned.

---

## 2. Story & Tone

- **Premise:** You wake in a black room with one square. Walk into it and the game begins to unlock.
- **The slow reveal:** Enemies have generated names and speech ("why shoot us, we are friends!", "I'm scared!"). The more you kill, the clearer it gets that they are not monsters. **[built]** names and speech; **[planned]** escalating lines per level.
- **The narrator ("the Keeper"):** **[built]** A cold voice in lowercase text that runs this place. It starts out sounding like a tutorial, then a warden, then a judge. It only says the word "purgatory" in the last level (Permanence, file 10). The player should never be sure whether it is God, the game or her. In the true ending it speaks in unison with the ghost and admits it was her all along. (Cut that line if the narrator should stay God.)
- **You, the killer:** short, flat lines in a different colour, shown under the player. You're cold and unbothered, you enjoy being here, and you never apologise. The horror comes from you not caring.
- **Script (draft):**

  | Lvl | Narrator (entry) | You | Narrator (exit) |
  |---|---|---|---|
  | 0 | "you can hear me?" · "go through the portal." | *(silent)* | "good. it remembers how to walk." |
  | 1 | "you found it again." · "interesting." | "Again?" | "nothing here yet. there will be." |
  | 2 | "you will require some help." | *(gets gun)* "Oh, that's nice." | "they gave you that. remember who gave you that." |
  | 3 | "find the secrets." · "you were always good at hiding things." | "Was I?" | "keep going. it only gets louder." |
  | 4 | "these ones can talk now." · "listen to them, if you like." | *(first kill)* "They talk a lot." | "how many was that?" |
  | 5 | "you don't count them, do you." | "Should I?" | "someone is." |
  | 6 | "you've been here before." · "you'll be here again." | "Deja vu. Cute." | "round and round. that's the point." |
  | 7 (file 11) | "you got out of the maze. it let you." | "It didn't have a door I liked." / "KWATZ! every door is the same door. you just keep opening it." | "two rings. she was guarding you from yourself. it didn't take." |
  | 8 (file 7) | "she's awake." | "Who?" | "run. or don't. she's patient." |
  | 9 (file 12) | "she let you go. she always does." | "She'll be back." / "THWACK! the one who waits is never late. ask her." | "the floor turned, and you kept your feet. the next rooms won't ask." |
  | 10 (file 8) | "the walls are tired of you." | "The walls can join the queue." | "nothing here is built to hold you. only to wear you down." |
  | 11 (file 13) | "the walls are quiet again. that should worry you." | "Quiet suits me." / "KWATZ! the echo is only you, a little late. listen." | "he walked where you walked, and fell where you didn't. next, everything you broke." |
  | 12 (file 9) | "everything you broke, again, in order." | "Greatest hits." | "they keep coming back. that's what this place is for." |
  | 13 (file 10) | "this is purgatory." · "it was always purgatory." · "you came in with blood on your hands and asked for a gun." | "And you gave me one." | "you can stay as long as you like. you will." |

- **Ghost Realm lines:** Narrator and ghost together: "you brought her here." / "YOU BROUGHT ME HERE." · "every one of them had a name. you never read them." · Ghost: "WHY DID YOU DO THIS TO ME?" You: "You were in the way." · Narrator, in the ghost's colour: "I was always the one talking. I wanted you to see it." · Last line, you, in a black room with one square: "...Again?" (This loops back to Level 0.)
- **Event lines:** first kill ("that one had a family." / "Didn't we all."), 100th kill, lingering in a room ("don't stay too long. she notices."), first ghost ("Oh. Hello again."), death ("not yet." / "again."), trophy room ("you kept them. of course you did." / "It's a collection."), home room ("you shouldn't be in here." / "It's my house." / "it was hers too."), matrix room, shop, pacifist hint ("...oh?"), pacifist ending ("you could have done this the whole time." / "Where's the fun in that?"), buying the ghost trap ("you'd cage her too." / "Worked last time."), stuck without a key or a bomb ("locked in? a gift. for you.", and one appears beside you). Deja vu (a wrong turn in the Level 6 maze, about one time in three, once a level): You: "Deja vu. I get to kill them all again. Is this supposed to be purgatory? This is fun." The Keeper, one of (he never says the word himself before Level 10): "fun. the ox also thinks the field is his. KWATZ!" · "KWATZ! the wheel only turns because you keep pushing it." · "whose clock do you think this is? KWATZ!" · "there is no clock here. you brought yours. KWATZ!"
- **Data:** a `narration` block in each level JSON (`intro`, `outro`, `player`), event lines in `json/narration/events.json` (same shape as `enemies/lore/speech.json`). The narrator itself can be an unlock, so the voice "turns on" in Level 0.
- **The ghost:** Linger too long in a room and a ghost appears. It cannot really be killed, it follows you between rooms, and its lines ("WHY DID YOU DO THIS TO ME?", "JUDAS!!!") are personal. **[built]** spawn, follow, speech.
- **The twist (secret ending):** The ghost is your wife. You killed her. The final realm is filled with everyone you killed.
- **The theme, said out loud once:** every game hero is a bit of a monster. Link breaks into houses, Mario stomps turtles who were minding their own business. Vertex Void just refuses to look away.
- **Tone:** deadpan, a little funny, increasingly uneasy. Never gory: shapes fade, shatter or dissolve.

---

## 3. Core Loop

**Moment to moment (seconds):** enter room → doors lock → dodge and shoot (or solve the room) → doors open → grab drops.

**Floor (minutes):** explore a generated floor → find shop / secret / upgrade rooms → beat the boss → step into the portal.

**Run (a session):** clear levels in order → each level grants unlocks → die and restart, keeping permanent unlocks and red shards. A new run, a restart or a page reload drops the gun, bomb and everything else picked up; a run that starts past Level 2 gets the basic gun and bomb.

**Meta (whole game):** unlock every feature → find the secret rooms → choose an ending (normal, pacifist, ghost realm) → permanence mode for replay.

### Pressure systems inside a room
- **Ghost timer:** stay in a cleared room past the timer (20s default) and the ghost spawns. **[built]**
- **Speedy timer:** clear a room fast for a bonus drop. **[built]**
- **Streaks:** Perfect (no damage, all kills), No-Damage and Shooter (accuracy) streaks pay out reward tables. **[built]**

---

## 4. Structure: Levels

The game is **Level 0 (prologue) plus 10 levels**. Clearing Level 10 finishes the game. Levels 0–3 return you to the welcome screen (the game is still "assembling"); from Level 4 the run is continuous.

| # | Name | What happens | Boss | Status |
|---|------|--------------|------|--------|
| 0 | *(no name)* | Black room, one portal. Nothing else. | none | **[built]** |
| 1 | The Beginning | One room and a portal. First unlocks. | Boss 1 | **[built]** |
| 2 | Tooling Up | First gun and bomb, first real boss. | Boss 2 | **[built]** |
| 3 | It Begins (For Real) | Second boss, more unlocks. | Boss 3 | **[built]** |
| 4 | Sokath, His Eyes Uncovered | First real enemies, shops, secret rooms, ghost. The real game starts. | Boss 4 | **[built]** |
| 5 | Oh My God, Level 5 | Full room pool, 10 rooms. | Halo, the Warden (a ring of guards and her 360 shot; she does not copy your gun) | **[built]** |
| 6 | 7-4 (Deja Vu) | Golden-path maze: a wrong door takes you back to the start room, shows the room behind it in red on the minimap and fills the beaten rooms with enemies again (doors open). The minimap is hidden until the fifth wrong door, when the Keeper hands it over, and gold rooms only open onto the one before and the one after; room names end in "deja vu". | Boss 6 | **[built]** |
| 7 | The Elder Warden *(file 11)* | An ordinary level between the maze and the chase: no special levels back to back. | Halo, the Elder Warden (Halo with two rings turning against each other, harder charges, and she fires your gun back at you: only she copies it) | **[built]** |
| 8 | Ghost Chase *(file 7)* | The ghost follows you through every door, faster as you go. Doors never lock and there is no short route. The way out is the Ghost Break. | none, just the way out | **[built]** |
| 9 | Twist of Fate *(file 12)* | An ordinary level, a taste of what's next. | Vertigo, the Room Twister (its attack is the room: a new twist every few seconds, with a warning) | **[built]** |
| 10 | Crazy Rooms *(file 8)* | Every room has a twist (reverse, shrink, grow, rotate, turn and shrink at once, or turn with the controls turning too). Scroll is still planned. | The Keystone | **[built]** |
| 11 | Echoes *(file 13)* | An ordinary level before the Boss Rush. | Echo Snr | **[built]** |
| 12 | Boss Rush *(file 9)* | Every boss back to back, in the order you met them. | All | **[built]** |
| 13 | Permanence *(file 10)* | A few hard rooms and the final boss. Clearing it ends the game and unlocks Permanence Mode. The secret ending portal is planned. | The Transformer | **[built]** |

**Floor generation [built]:** start room, `NoRooms` normal rooms from the level's pool, a boss room at the end of the golden path, plus optional shop, upgrade, trophy, home and matrix rooms. Seeded, so runs can be shared.
Rooms are weighted by `hardness` along the level (optional `minHardness` / `maxHardness` per level). **[built]**
**Planned:** pick rooms by `maxRooms` and player modifiers instead of fixed per-level lists; always guarantee a keyless route to the boss.

---

## 5. Mechanics

### 5.1 Player
- Choose a shape (square, circle, triangle), each with different base stats. **[built]** (character select is itself an unlock)
- Stats: HP, max HP, speed, shield (HP, regen), inventory (keys, bombs, green/red shards). **[built]**
- Planned stats: luck (drop, secret and bonus-room chance), charisma (turn enemies into pets), mass/drag/bounciness.
- Triangle should point where it is moving; add an idle state; motion blur above 2× base speed. **[planned]**

### 5.2 Guns
Data-driven JSON: speed, damage, range, fire rate, spread, ammo type (reload / recharge / finite), explode, homing, pierce, wall-bounce, curve, crits, freeze, multi-direction. **[built]**
- Player guns: peashooter, 2-way, 4-way, 360, shotgun, geometry, ghost, pacifier. **[built]**
- Planned guns: critical, freeze, angry, cosine, shard gun (push 50 items into portals).
- Bullet modifiers are picked up as items and stack for the rest of the run: they come with you to every gun you pick up, and through level transitions. A gun you drop keeps the ones it had, and only gets the ones it missed if you pick it up again. **[built]**

### 5.3 Bombs
Normal, red, golden, remote, ghost. Damage, timer, radius, can open locked/red doors, can be kicked. **[built]**
Planned: blast wave that travels (so you can outrun it), chained remote detonations in sequence.

### 5.4 Items & rarity
Common / uncommon / rare / legendary drop tables per reward source (room clear, boss, streaks, ghost). **[built]** Planned: epic tier; only drop unlocked items; drop pool weighted by room hardness and luck.

### 5.5 Currency
- **Green shards:** run currency, lost on death. Spent in shops. **[built]**
- **Red shards:** permanent currency from bosses and the portal. Spent in the upgrade room and secret shop; bankable. **[built]**
- Feeding items into the portal converts them to red shards. **[built]**

### 5.6 Unlocks (the core hook)
On level completion the room's `unlocks` list is granted one by one with a reveal screen. Unlocks can switch on game features (`game.json` flags), add guns, bombs, inventory or modifiers, and change the start level. **[built]**
Unlocks are permanent until a factory reset. Picking up a boss's unlock for a gun, bomb, modifier or supplies also gives you the first one there and then.

### 5.7 Rooms
- **Normal**, **boss**, **start**, **shop**, **upgrade** (permanent stat buys), **trophy** (every enemy type you have killed, on display at its own size, filling the room as you collect more; bosses show off their attacks, but nothing can hurt you in there), **home** (bomb into it; secret), **matrix** (the debug room, part of the world). **[built]**
- Doors: open, key-locked (yellow), enemy-locked (red, can be bombed). **[built]**
- Variety (Level 4 up): rooms are picked by `hardness`, getting harder deeper into the level and rarely repeating; a room can come in several sizes (its own `sizes`, or the level's `roomSizes`); and rooms get **obstacles**: walls (block everything), crates (bombs break them), void pits and metal spikes (both hurt the player, enemies walk around them, bombs can't break them; a fall into a pit costs 1 health and puts you back on the floor, and for 3 seconds after that falling in again doesn't hurt: game.json `pitCooldown`, in ms). Obstacles are authored in the room editor or come from random layout presets (pillars, L-shape, cross, ring, crates, pits, spikes, bunker) listed in the level's `layouts`. Levels 1–3 stay plain on purpose (intro levels). **[built]**
- Rewards scale with hardness: clearing a room drops from the `rewards.roomClear` hardness ladder in game.json (a room's own `item` table overrides it, e.g. the treasure room's 35% legendary). The speedy timer is worked out from the room's enemy health unless the room sets `speedGoal`. Perfect, no-damage and sharp-shooter stay streaks (each room counts 1); their payout is sized by the average hardness of the rooms in the streak, and perfect pays most. A room's `keyBonus` multiplies the key bonus. The room editor previews all of this. **[built]**
- Rush rooms: fought in waves with the doors locked until the last one is dead. A room's `rush` is either a number of waves (its own enemies again, one more each time, at most double) or a list of exact waves, which can hold any enemy including gauntlets and bosses. Each extra wave adds 1 to the hardness used for rewards (max 10). **[built]**
- Room modifiers: a normal room can have a twist, set by the room's `modifier` or handed out by the level when it is made. `modifierChance` is the share of the level's rooms with enemies that get one, `minModifiers` the fewest (1 by default, so every level with such a room has a special room), and `modifiers` the types it can use (`game.json` has all of them as the default). The types are dealt like cards from a shuffled deck, so each comes up once before any comes up twice. A banner says which on the way in, and it adds 1 to the hardness used for rewards. **Backwards**: the movement keys are reversed, aiming isn't. **Squeeze**: the walls close in until the room is cleared; let them get down to a 120px gap and you're crushed. They take three times the room's speedy goal (at least 40 seconds), and swallow obstacles as they go. **Large**: you grow to a bit over double size in 15 seconds, fastest at the start, which makes you easier to hit, and shrink back when the room is cleared. **Rotate**: the room turns until it is cleared (a gentle tilt if your system asks for less motion), and the controls keep matching the screen. **Spiral**: rotate and squeeze at once. **Dizzy**: rotate, and the controls turn with the room. **Wobble**: the room sways a little until it is cleared. **Wave**: the whole picture ripples along a moving cosine until it is cleared (much gentler if your system asks for less motion). **Dark**: the room goes black except for a circle of light round you and round each of your shots; enemy shots glow a little so you can see them coming. The lights come up when it is cleared. **Ice**: you are slow to get going, slow to turn, and keep sliding when you let go; walls stop you. **Wind**: one way (the seed picks which of eight), the player, the enemies that move, and every bullet drift with it; you can still walk against it. **Wrap**: walk into a wall and you come out of the opposite one (unless something is in the way there), and each bullet comes back in on the other side once. **[built]**
- More special rooms: dark, ice, wind, wrap-around, mirror and scrolling. **[planned]**, Phase 2
- Layouts designed together with their enemies on a tile grid, new room shapes (corridor, tall, wide, double, L) and new types (challenge, item, sacrifice). **[planned]**, Phase 2
- Secret rooms: each room in a level's `secretrooms` is put next to a random room off the golden path, behind a hidden door. A bomb by the wall shows the door, and a key (or a bomb that opens locks) opens it. Levels 4 to 6 hide a **Hidden Stash**, a small room with no enemies and good drops. **[built]**

### 5.8 Enemies
Templates (grunt, tank, bosses, ghost) multiplied by variants (speedy, small, large, massive, mega, gunner, turret) and shapes. Angry mode on hit. The room editor sets all of these per enemy, plus size, health, speed, damage, colour and gun overrides (the entry's `modifiers`). Generated names, titles and speech. **[built]**
Gauntlet: a spawn pad on the floor (never moves or shoots) that makes an enemy every few seconds, up to 6 alive at once, until it is destroyed. Its minions drop nothing. **[built]**
Bosses: every attack has a warning first, and after the big ones the boss is dazed: it takes double damage and is safe to touch. **[built]**
- Boss 2 leaps at a marked spot. Boss 3 charges until it hits a wall. Boss 4 poops bombs (shoot one to set it off under it) and splits in two, twice.
- Boss 5, the Guardian, has a ring of shields that grows back once at half health. Boss 6, Deja Vu, runs along the path you just took, then hides among fakes (they are slightly see-through).
- Boss 8, the Keystone, has a BIG GUN: a laser follows you, locks, and the shell leaves a hole in the floor. Shoot the gun off and it leaps and charges instead.
- Boss 10, the Transformer, has limbs to shoot off and a second phase.
- All of it is set in the boss's JSON (`moves`, `phases`, `ring`, `split`, `poop`, `limbs`; see the top of `Bosses.js`).

Mini bosses: Levels 8 and 10 have one room with a mini boss, red on the minimap until it is beaten, with better drops. Each level has two possible ones (level JSON `miniBoss`), and the seed picks which one you get and where. Level 8: the Apprentice (a small version of the BIG GUN) or Hopper (three leaps, then dazed). Level 10: Double Trouble (charges, splits in two) or Prickles (a spinning ring of shields). They don't set off the curse. **[built]**
Planned: turrets as a proper type with staggered fire and line of sight; swarm enemies; moods (happy, dazed, confused); "WITNESS ME" enemies who flee and regroup at the boss; enemies who steal your items; hit/death sounds in JSON; speech shown under the enemy.

### 5.9 The Ghost
Spawns after the room timer, has huge HP, follows you through doors, locks rooms, forces its own music, avoids boss/shop/home/matrix rooms. In the trophy room ghosts flee from you. **[built]**
Planned: respawns fully healed if you get far away; won't enter rooms with an indestructible enemy; passes through bombs and solid things; correct position when you backtrack; on the welcome screen.

### 5.10 Endings
1. **Normal ending:** beat Level 10's boss, roll credits, unlock Permanence Mode.
2. **Pacifist ending:** clear all 10 levels without killing anyone. Every room can be solved with switches (stand on them for X seconds, in sequence, or with your weight / pushed objects). Reward: the Pacifist gun. **[planned]** (switches exist for shops/upgrades only)
3. **Ghost Realm (true ending):**
   - Option A, hard: kill the ghost (technically possible, it has enormous HP). Equip the ghost gun it drops, go to the trophy room, take the portal to the Ghost Realm.
   - Option B, clever: buy the **ghost trap** in the secret shop (10,000 red shards), hold the ghost in it for 5 seconds, push the trap to Level 10's portal, release it. The ghost is sucked in and a second portal opens.
   - **Ghost Realm:** a brutal final level filled with everyone you killed. You learn the ghost was your wife. **[planned]**
4. **Feed the portal:** with the kick/push item, push every item on a floor into the last room; standing on the portal sucks them all in as shards. Achievement. **[partial]** (portal scrap built, push-objects not)

### 5.11 Modes
- **Permanence Mode** (unlocked by finishing): switched on at the welcome screen. Every enemy has more health, damage and speed (`permanenceMode` in game.json), and the upgrade room also sells gun modifiers (homing, pierce, bounce, explode) that stay on every gun you hold while the mode is on. **[built]**, light version
- **Iron Man Mode:** one hit and you're dead, modifiers reset. **[planned]**
- **Speedrun:** splits per level, best run time; online leaderboard later. **[partial]**
- **"Catch them all":** kill every enemy type to unlock the home room. **[partial]**

---

## 6. Controls

| Action | Keyboard |
|---|---|
| Move | W A S D |
| Shoot | Arrow keys |
| Interact / pick up / kick | Space |
| Drop bomb | B |
| Pause | P |
| Music / SFX toggle | 7 / 8 |
| New run / replay level | 9 / 0 (kept off the letter keys so they can't be hit mid-fight) |
| Main menu (game over) | M |
| New game (factory reset) | N, then D |
| **Planned:** inventory / full map / stats | I / M / S |

Gamepad (twin-stick) **[built]**. Touch controls for phones and tablets, held sideways: a stick under each thumb, USE, BOMB and pause buttons (`Touch.js`) **[built]**.

---

## 7. Art Direction

- **Pure vector geometry** on black. Player, enemies, bullets and pickups are flat shapes in a saturated palette (red, blue, green, yellow, purple, orange, teal).
- **Colour means something:** red = danger/angry, yellow = keys/locked, red shards vs green shards, ghost = pale white.
- **Presentation layers are unlocked:** the game starts as almost nothing on screen; the HUD, minimap, stats panel, room names and timers appear as you earn them.
- **Front end:** a demoscene-style "cracktro" title screen. Font: Orbitron.
- **Juice:** screen shake, floating text, death fades, matrix rain in the matrix room, ghost border vignette.
- **3D glasses** (boss drop or item) make everything solid until the run ends: the room's walls, shut doors, obstacles, chests, switches, items, bombs, bullets, you and the enemies all get darker sides, and pits go down. See `Glasses.js`.
- Planned: blur at high speed, more shapes (pentagon through decagon, irregular polygons, faux-3D solids).

## 8. Audio Direction

- **Music:** chiptune. Cracktro theme, intro, per-level tracks (4, 5, 6), ghost theme that overrides everything when the ghost locks a room, trophy room theme, end credits. Music itself is an unlock; if you reach the Level 6 maze with it locked or muted, the Keeper turns it on, because the track is the hint.
- **SFX:** synthesized tones (Web Audio), unlocked at the end of Level 0.
- Planned: per-gun fire sounds, enemy yelps by mood, button clicks, a sting when you pass near a secret, a "broken gun" click on empty fire, narrator VO or text-to-speech.

---

## 9. Technical

- Vanilla JavaScript ES modules, HTML5 canvas, no build step. Serve with any static server.
- Everything is data-driven JSON: `game.json`, levels, rooms, enemies, items, unlocks.
- Saves in `localStorage` (session, unlocks, stats, currency). Planned: a local DB (sql.js) that can sync to a server for leaderboards.
- Tools: in-browser room editor (`editor.html`), debug panel, Playwright tests.

## 10. Scope

**Must have for 1.0:** Levels 0–10 playable end to end, normal ending, Permanence Mode unlock, ghost trap and Ghost Realm ending, inventory/map/stats screens, game over cause, narration, save reliability.

**Should have:** pacifist route and gun, Level 8 special rooms, more enemy behaviours, per-gun SFX, achievements.

**Could have / post-1.0:** Iron Man, online leaderboard, gamepad/touch, visual editors for enemies/items, matter.js physics, charisma/pets.

**Out of scope:** multiplayer, sprite art, procedural music.
