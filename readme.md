# JS Dungeon Crawler - Vertex Void (Rogue Demo)

A web-based roguelike dungeon crawler built with JavaScript. Explore procedurally generated rooms, defeat enemies, collect items, and battle bosses!

## How to Play

### Controls

| Action | Key |
| :--- | :--- |
| **Move** | `W`, `A`, `S`, `D` |
| **Shoot** | `←`, `↑`, `↓`, `→` (Arrow Keys). Two together (`↑` + `→`) shoot diagonally |
| **Interact / Item** | `Spacebar` (Pick up items, enter doors) |
| **Place Bomb** | `B` |
| **Pause Game** | `P` |
| **Toggle Music** | `7` |
| **Toggle SFX** | `8` |
| **New Run** | `9` (play, pause, game over) |
| **Replay Level** | `0` (play, pause, game over) |
| **Main Menu** | `M` (Game Over / Win screen) |
| **New Game (Hard Reset)** | `N` (Main Menu) |

### Joypad

Any pad the browser knows (Xbox, PlayStation, Switch Pro and most others) works. `A` and `B` mean the buttons marked A and B, so on a Switch Pro pad A is on the right as usual. On a PlayStation pad A is ✕ and B is ◯. While you play with a pad, prompts in the game name its buttons ("Press A" rather than "Press SPACE"); press a key and they go back to keys.

| Action | Pad |
| :--- | :--- |
| **Move** | Left stick or d-pad |
| **Aim and shoot** | Right stick (8 directions) |
| **Interact / Item** | `A` |
| **Place Bomb** | `B`, `RB` or `RT` |
| **Pause** | `START` or `SELECT` |
| **Title screen** | `A` / `START` start, left / right pick a character, `SELECT` delete save, `Y` Permanence, `LB` music, `RB` sound |
| **Menus** (pause, game over, bank, portal) | d-pad or left stick to move, `A` to press, `B` to go back (Continue, Cancel, Close). In the bank, up / down change the amount |

The pad rumbles when you're hit, at anything that shakes the screen (bombs going off, boss stomps and charges), with each shot of a gun with recoil (the shotgun kicks), when the Keeper warns you the ghost is coming and when she appears, and when a boss or you die. The **Secret Sense** upgrade (upgrade room, 2500 red shards) plays a sonar ping (and the pad knocks twice) when you walk into a room that hides a secret wall you can bomb. The debug tools are keyboard only. Browsers don't count a pad button as a click, so if the music is still blocked it waits for a key or a click.

### Phone and tablet

Open the game in the phone's browser and hold it sideways (held upright, it pauses and asks you to turn it). The touch controls show on a touch screen, and go away when you press a key or a pad button. You and the enemies are drawn bigger there (the picture only: what hits what is the same everywhere).

| Action | Touch |
| :--- | :--- |
| **Move** | Left thumb, anywhere on the left half: a stick appears under it |
| **Aim and shoot** | Right thumb, anywhere on the right half (8 directions) |
| **Interact / Item** | `USE` |
| **Place Bomb** | `BOMB`, once you have had one (it shows how many are left) |
| **Pause** | The pause button, top right |
| **Menus and title screen** | Tap |

For the whole screen, use the full screen button (Android), or Share, then Add to Home Screen (iPhone). The modifiers panel and the debug tools don't show on a phone. An Android phone buzzes where a pad would rumble; iPhones don't let a web page do that.

### Game Mechanics

- **Objective**: Clear rooms, find the Boss Room, and defeat the Guardian to unlock the next level.
- **Health**: You start with 3 HP. Taking damage from enemies or bombs reduces HP.
- **Bombs**:
    - Use bombs (`B`) to damage enemies or open locked doors.
    - **Yellow Locked Doors**: Require a Key or a Bomb to open.
    - **Red Forced Doors**: Lock when enemies are present. Use a Bomb to force them open if you need a quick escape!
- **Ammo System**:
    - Weapons have different ammo types:
        - **Reload**: Mag + Reserve. Reloads automatically when empty.
        - **Recharge**: Infinite ammo that recharges over time after depletion.
        - **Finite**: Ammo depletes until empty. "OUT OF AMMO".
- **Items**:
    - **Keys**: Open locked doors.
    - **Bombs**: Replenish your bomb supply.
    - **Health Potions**: Restore HP.
    - **Shards**:
        - **Green Shards**: Session currency (reset on death).
        - **Red Shards**: Permanent currency (kept across runs).
- **Unlocks**:
    - Completing levels and achievements unlocks new items (Guns, Bombs) and features.
    - Unlocks are permanent unless you perform a **Hard Reset**.

### Save System

- **Session Save**: The game auto-saves your current run (Health, Inventory, Level).
- **Unlocks**: Unlocks are saved permanently.
- **New Game (`N` + `D`)**: Performs a **FACTORY RESET**. This deletes ALL progress, including Unlocks and Red Shards.
- **Completing a Run**: When you beat the game, your Session is wiped (so you can start fresh), but your Unlocks and Red Shards are PRESERVED.

## Installation / Running

1. **Prerequisites**: You need a local web server to run the game (due to JSON file loading).
2. **Run with Python** (e.g., Mac/Linux):
   ```bash
   python3 -m http.server
   ```
3. **Run with Node** (if `http-server` is installed):
   ```bash
   npx http-server .
   ```
4. Open your browser to `http://localhost:8080` (or whatever port is displayed).

## Configuration Files

The game is highly data-driven. You can modify the JSON files in the `json/` directory to change gameplay mechanics.

### `json/game.json`
Global game settings.
- `startLevel`: The starting level file (e.g., `json/levels/1.json`).
- `music`: Default music state (`true`/`false`).
- `soundEffects`: Default SFX state.
- `itemPickup`: Toggle item pickup mechanic.
- `showStatsPanel`: Toggle UI visibility.
- `showWelcome`: Toggle welcome screen.
- `debug`: Debug flags (God Mode, etc.).

### `json/rewards/items/guns/*.json`
Defines weapon behavior.
- `Bullet`:
    - `speed`: Bullet travel speed.
    - `damage`: Damage per bullet.
    - `range`: Max distance bullet travels.
    - `fireRate`: Cooldown between shots.
    - `spreadRate`: Spread angle for multiple bullets.
    - `ammo`:
        - `type`: "reload", "recharge", "finite".
        - `amount`: Shots per clip/magazine.
        - `maxAmount`: Total reserve ammo.
    - `Explode`:
        - `active`: Enable bullet explosion.
        - `shards`: Number of shrapnel shards.

### `json/rewards/items/bombs/*.json`
Defines bomb properties.
- `damage`: Damage dealt to enemies.
- `timer`: Time in ms until explosion.
- `explosion`:
    - `radius`: Blast radius in pixels.
    - `canDamagePlayer`: If `true`, the player takes damage from their own bombs.
- `doors`:
    - `openRedDoors`: If `true`, forces open red (enemy-locked) doors.
   
> **Note**: Every item JSON file MUST have a `"location"` property matching its path (e.g., `"location": "rewards/items/bombs/ghost.json"`). This is critical for the game to identify the item on pickup.
 
### `json/enemies/*.json`
Defines individual enemy stats.
- `hp`: Enemy health.
- `speed`: Movement speed.
- `damage`: Damage dealt to player.
- `special`: If `true`, the enemy is a special type (Boss, Ghost).

## Credits
- **Design & Code**: Cryptoskillz
- **Art & Assets**: Generated with AI
- **Music**: 
grand_project (Pixabay) / intro
Bloom / Level 4 / https://chipmusic.org/L-tron/music/bloom
end credits / MezzanineStairs / https://chipmusic.org/MezzanineStairs/music/questionable-victory-2a03
