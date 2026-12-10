// Node-only. Not required by core.js, platform-browser.js, or index.browser.js —
// writing to a real filesystem is inherently a Node thing, so this stays out
// of the browser bundle entirely rather than being stubbed there.
const fs = require("fs");
const path = require("path");

/**
 * Extracts matched entries from a zip directly to disk, streaming each
 * entry's data straight into a write stream instead of buffering it in
 * memory first. Intended for large archives (APKs, IPAs, etc.) where you
 * want the extracted files on disk, not held as Buffers.
 *
 * Guards against zip-slip: an entry name containing ".." (or an absolute
 * path) that would resolve outside destDir is rejected rather than written,
 * since a zip's central directory is attacker-controllable data and nothing
 * about the zip format prevents a malicious "../../etc/passwd"-style name.
 *
 * @param {import("./core").Unzip} unzip - an Unzip instance
 * @param {(string | RegExp | ((entryName: string) => boolean))[]} whatYouNeed
 * @param {string} destDir
 * @param {{ onEntry?: (entryName: string, outPath: string) => void }} [options]
 * @returns {Promise<string[]>} paths written, in the order their entries completed.
 * Resolves only after every write stream has flushed to disk; rejects on any
 * write-stream error.
 */
async function extractToDir(unzip, whatYouNeed, destDir, options = {}) {
  const resolvedDest = path.resolve(destDir);

  const written = [];
  const openStreams = new Map();
  const streamErrors = [];
  // Per-entry completion promises: the returned promise must not resolve
  // before the last byte of the last entry is actually on disk, and a
  // write-stream failure must reject instead of crashing the process via an
  // unhandled 'error' event (EACCES, ENOSPC, EISDIR for a directory entry...).
  const pending = new Map();
  let failed = false;

  const track = (name) => {
    const entry = { promise: null, resolveEntry: null, rejectEntry: null };
    entry.promise = new Promise((resolve, reject) => {
      entry.resolveEntry = resolve;
      entry.rejectEntry = reject;
    });
    pending.set(name, entry);
    return entry;
  };

  const failAll = (error) => {
    failed = true;
    for (const entry of pending.values()) entry.rejectEntry(error);
    for (const ws of openStreams.values()) ws.destroy();
    openStreams.clear();
  };

  await fs.promises.mkdir(resolvedDest, { recursive: true });

  try {
    await unzip.extractStream(whatYouNeed, {
      onEntry(name) {
        const outPath = path.resolve(resolvedDest, name);
        const relative = path.relative(resolvedDest, outPath);
        if (relative.startsWith("..") || path.isAbsolute(relative) || relative === "") {
          // Zip-slip attempt — refuse to write outside destDir. We can't
          // reject() from inside this callback (extractStream's contract is
          // sync onEntry/onData, async completion), so we record it and
          // surface it once the stream settles, and simply never open a
          // write stream for this entry (its data callbacks become no-ops).
          streamErrors.push(
            new Error(`Refusing to extract "${name}" — resolves outside the destination directory (zip-slip).`)
          );
          return;
        }

        const entry = track(name);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const ws = fs.createWriteStream(outPath);
        openStreams.set(name, ws);
        ws.on("error", (error) => {
          if (!failed) failAll(error);
          entry.rejectEntry(error);
          openStreams.delete(name);
        });
        entry.promise
          .then(() => written.push(outPath))
          .catch(() => undefined);
        if (options.onEntry) options.onEntry(name, outPath);
      },
      onData(name, chunk, isLast) {
        const ws = openStreams.get(name);
        if (!ws) return; // zip-slip entry — silently dropped, error reported after
        ws.write(chunk);
        if (isLast) {
          openStreams.delete(name);
          const entry = pending.get(name);
          ws.end(() => entry && entry.resolveEntry());
        }
      },
    });
  } catch (error) {
    failAll(error);
    throw error;
  }

  await Promise.allSettled([...pending.values()].map((e) => e.promise));

  if (failed || streamErrors.length > 0) {
    throw streamErrors[0] ?? new Error("extractToDir: one or more write streams failed");
  }

  return written;
}

module.exports = { extractToDir };
