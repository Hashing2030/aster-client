const fs = require('node:fs');
const path = require('node:path');

/**
 * Keep the lossless tool-result receipts bounded. Only Aster's own archive
 * directory is touched; newest files win and both age and count are enforced.
 */
function pruneToolArchives(dir, { maxFiles = 100, maxAgeMs = 7 * 24 * 60 * 60 * 1000, now = Date.now() } = {}) {
  let names;
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch {
    return { removed: 0, kept: 0 };
  }
  const entries = [];
  for (const name of names) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      if (stat.isFile()) entries.push({ name, mtimeMs: stat.mtimeMs });
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let removed = 0;
  let kept = 0;
  entries.forEach((entry, index) => {
    const expired = now - entry.mtimeMs > maxAgeMs;
    if (index >= maxFiles || expired) {
      try {
        fs.unlinkSync(path.join(dir, entry.name));
        removed += 1;
      } catch {}
    } else {
      kept += 1;
    }
  });
  return { removed, kept };
}

module.exports = { pruneToolArchives };
