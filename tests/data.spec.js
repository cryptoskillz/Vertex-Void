// Pure data checks, no browser needed
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', 'json');

function walk(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
        e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
}

test('every JSON file parses', () => {
    for (const file of walk(ROOT).filter(f => f.endsWith('.json'))) {
        expect(() => JSON.parse(fs.readFileSync(file, 'utf8')), file).not.toThrow();
    }
});

test('every reward item "location" matches its own path', () => {
    const items = walk(path.join(ROOT, 'rewards', 'items')).filter(f => f.endsWith('.json'));
    for (const file of items) {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!data.location) continue;
        const rel = path.relative(ROOT, file).split(path.sep).join('/');
        expect(data.location, file).toBe(rel);
    }
});

test('manifest files are spelled "manifest.json"', () => {
    const bad = walk(ROOT).filter(f => /mani?fe?st/i.test(path.basename(f)) && path.basename(f) !== 'manifest.json');
    expect(bad).toEqual([]);
});
