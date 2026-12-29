// Armed or not, for every check that cares (the boss escape switch, puzzle rooms, the Keeper): a gun that hurts,
// or a bomb that hurts with some to throw. The pacifier (bubbles) and the pacifier bomb (confetti) are neither.
import { Globals } from './Globals.js';
import { bombId } from './Persistence.js';

export const harmlessGun = (gun = Globals.gun) => !!(gun?.Bullet?.NoBullets || gun?.Bullet?.bubbles);
export const harmlessBomb = (bomb = Globals.bomb) => !!bomb?.explosion?.confetti;
export const hasGun = () => !!Globals.gun?.Bullet && !harmlessGun();
// (Bomb ammo with no bomb to throw it with doesn't count: Pip's and Bran's rooms come before you have one)
export const canBomb = () => !!bombId() && !harmlessBomb() && (Globals.player?.inventory?.bombs || 0) > 0;
export const armed = () => hasGun() || canBomb();
