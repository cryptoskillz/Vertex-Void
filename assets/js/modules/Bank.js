// Bank.js - Bank: the piggy bank deposit/withdraw modal.
// Moved out of Game.js unchanged (Dec 2026).
import { Globals } from './Globals.js';
import { STATES } from './Constants.js';
import { log, spawnFloatingText } from './Utils.js';
import { SFX } from './Audio.js';
import { Save, KEYS } from './Persistence.js';

// --- BANK / ATM UI ---
export function bankDeposit(amountStr) {
    if (Globals.gameState !== STATES.BANK) return;

    let amount = parseInt(amountStr);
    if (isNaN(amount) || amount <= 0) return;

    let bankedShards = Save.int(KEYS.PIGGY_BANK);
    let inventoryShards = Globals.player.inventory.greenShards || 0;

    if (inventoryShards > 0) {
        // Cap deposit amount to what player actually has
        const depositAmt = Math.min(amount, inventoryShards);

        bankedShards += depositAmt;
        Globals.player.inventory.greenShards -= depositAmt;
        Save.set(KEYS.PIGGY_BANK, bankedShards);

        // Update UI
        if (Globals.elements.bankInvVal) Globals.elements.bankInvVal.innerText = Globals.player.inventory.greenShards;
        if (Globals.elements.bankVaultVal) Globals.elements.bankVaultVal.innerText = bankedShards;

        SFX.atmDeposit();
        log(`Deposited ${depositAmt} green shards. Total: ${bankedShards}`);
        document.getElementById('bankMessage').innerText = "Deposited " + depositAmt + " green shards.";
        spawnFloatingText(depositAmt, 'green', Globals.player.x, Globals.player.y);
    } else {
        if (SFX && SFX.cantPickup) SFX.cantPickup();
    }
}

export function bankWithdraw(amountStr) {
    if (Globals.gameState !== STATES.BANK) return;

    let amount = parseInt(amountStr);
    if (isNaN(amount) || amount <= 0) return;

    let bankedShards = Save.int(KEYS.PIGGY_BANK);

    if (bankedShards > 0) {
        // Calculate the player's max capacity (usually 100 unless upgraded)
        const maxCapacity = Globals.player.inventory.maxGreenShards || Globals.player.maxGreenShards || 100;

        // Calculate how much room the player actually has
        const spaceAvailable = maxCapacity - Globals.player.inventory.greenShards;

        if (spaceAvailable <= 0) {
            document.getElementById('bankMessage').innerText = "Inventory full!";
            if (SFX && SFX.cantPickup) SFX.cantPickup();
            return;
        }

        // Cap withdraw amount to MIN of (requested amount, bank balance, available space)
        const withdrawAmt = Math.min(amount, bankedShards, spaceAvailable);
        document.getElementById('bankMessage').innerText = ""; // Clear message on success

        Globals.player.inventory.greenShards += withdrawAmt;
        bankedShards -= withdrawAmt;
        Save.set(KEYS.PIGGY_BANK, bankedShards);

        // Update UI
        if (Globals.elements.bankInvVal) Globals.elements.bankInvVal.innerText = Globals.player.inventory.greenShards;
        if (Globals.elements.bankVaultVal) Globals.elements.bankVaultVal.innerText = bankedShards;

        // Save inventory so player actually has them

        Save.set(KEYS.CURRENCY_GREEN, Globals.player.inventory.greenShards);

        if (SFX && SFX.atmWithdraw) SFX.atmWithdraw();
        spawnFloatingText(withdrawAmt, 'green', Globals.player.x, Globals.player.y);
        document.getElementById('bankMessage').innerText = "Withdrew " + withdrawAmt + " green shards.";
    } else {
        if (SFX && SFX.cantPickup) SFX.cantPickup();
    }
}

// Swap green shards from your inventory for red ones, at GREEN_PER_RED to 1
export const GREEN_PER_RED = 10;
export function bankConvert() {
    if (Globals.gameState !== STATES.BANK) return;
    const inv = Globals.player.inventory;
    const msg = document.getElementById('bankMessage');
    const green = inv.greenShards || 0, red = inv.redShards || 0, maxRed = inv.maxRedShards || 500;
    if (green < GREEN_PER_RED || red >= maxRed) {
        if (msg) msg.innerText = red >= maxRed ? "Red shards full!" : `Need ${GREEN_PER_RED} green shards.`;
        if (SFX && SFX.cantPickup) SFX.cantPickup();
        return;
    }
    inv.greenShards = green - GREEN_PER_RED;
    inv.redShards = red + 1;
    Save.set(KEYS.CURRENCY_GREEN, inv.greenShards);
    Save.set(KEYS.CURRENCY_RED, inv.redShards);
    const invEl = document.getElementById('bankInvVal');
    if (invEl) invEl.innerText = inv.greenShards;
    const redEl = document.getElementById('bankRedVal');
    if (redEl) redEl.innerText = inv.redShards;
    if (msg) msg.innerText = `Converted ${GREEN_PER_RED} green into 1 red shard.`;
    if (SFX && SFX.atmDeposit) SFX.atmDeposit();
}

export function bankClose() {
    if (Globals.elements.bankModal) {
        Globals.elements.bankModal.style.display = 'none';
    }
    Globals.gameState = STATES.PLAY; // Resume play
}
