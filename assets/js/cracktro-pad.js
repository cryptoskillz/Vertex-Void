// The intro (index.html) with a joypad: any button is a key press, so a pad can start it and skip on to the game.
// (Browsers don't count a pad button as a click, so music that is still blocked waits for a real key or click.)
(function () {
    if (!navigator.getGamepads) return;
    let prev = false;
    function frame() {
        requestAnimationFrame(frame);
        const down = [...navigator.getGamepads()].some(p => p && p.connected && p.buttons.some(b => b.pressed));
        if (down && !prev) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true }));
        if (!down && prev) window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', key: 'Enter', bubbles: true }));
        prev = down;
    }
    requestAnimationFrame(frame);
})();
