const { Unzip: FflateStreamUnzip, UnzipInflate } = require("fflate");
const { matchesWhatYouNeed } = require("./match");

/**
 * Splits an already-in-memory Uint8Array into chunks. Used when the input
 * to extractStream is a Buffer/Uint8Array/ArrayBuffer rather than a file
 * path or Blob — the compressed source is already fully resident in memory
 * (nothing to be done about that, the caller loaded it that way), but this
 * keeps the rest of the pipeline identical to the true-streaming case: matched
 * entries are still emitted incrementally via onData instead of being
 * buffered into one big returned object, so extracting many/large entries
 * doesn't hold them all in memory simultaneously.
 */
function* chunkBytes(bytes, chunkSize) {
  if (!Number.isFinite(chunkSize) || !Number.isInteger(chunkSize) || chunkSize <= 0) {
    throw new TypeError(`chunkBytes: chunkSize must be a positive integer, got ${chunkSize}`);
  }
  for (let i = 0; i < bytes.length; i += chunkSize) {
    yield bytes.subarray(i, i + chunkSize);
  }
}

// A complete zip ends with the End Of Central Directory record (signature
// 0x06054b50 LE = "PK\x05\x06"). fflate does not surface it, so scan the final
// chunk for it — requiring room for the record's fixed 22-byte header so random
// entry data containing those four bytes cannot be mistaken for the real EOCD.
function endsWithEocd(tail) {
  if (!tail || tail.length < 22) return false;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      return true;
    }
  }
  return false;
}

// See core.js's rethrowWithContext — same reasoning, duplicated here rather
// than shared because the streaming error surface (per-chunk callback) is
// different enough from the sync throw that sharing the call site added more
// indirection than it removed.
function contextualizeError(err) {
  const message = String((err && err.message) || err);
  if (/unsupported compression|invalid zip|invalid stored/i.test(message)) {
    const wrapped = new Error(
      `${message} — this archive may be password-protected or use a compression method fflate doesn't support. ` +
        "Encrypted/password-protected zip entries are not supported (fflate has no zip-encryption implementation)."
    );
    wrapped.cause = err;
    return wrapped;
  }
  return err instanceof Error ? err : new Error(message);
}

/**
 * Streams matched entries out of a zip archive without buffering the whole
 * archive or the whole set of decompressed outputs in memory at once.
 *
 * @param {AsyncIterable<Uint8Array> | Iterable<Uint8Array>} chunks
 *   The compressed zip bytes, in order, as they become available.
 * @param {(string | RegExp | ((entryName: string) => boolean))[]} whatYouNeed
 * @param {{
 *   onEntry?: (entryName: string) => void,
 *   onData?: (entryName: string, chunk: Uint8Array, isLast: boolean) => void,
 *   onEnd?: () => void,
 * }} handlers
 * @returns {Promise<void>}
 */
function streamExtract(chunks, whatYouNeed, handlers) {
  if (whatYouNeed != null && !Array.isArray(whatYouNeed)) {
    whatYouNeed = [whatYouNeed];
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const settleReject = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    const unzipper = new FflateStreamUnzip();
    unzipper.register(UnzipInflate);

    let pendingFiles = 0;
    let sourceEnded = false;
    // The tail of the input: a complete zip ends with the End Of Central
    // Directory record (signature 0x06054b50 LE = "PK\x05\x06"), which fflate
    // itself does not surface, so we check for it to tell a complete archive
    // from a truncated one.
    let lastChunk = null;

    const maybeResolve = () => {
      if (settled) return;
      if (sourceEnded && pendingFiles === 0) {
        settled = true;
        // onEnd throwing must not leave the returned promise pending forever
        // (the caller's only completion signal); surface the throw as a rejection.
        if (handlers.onEnd) {
          try {
            handlers.onEnd();
          } catch (err) {
            reject(err instanceof Error ? err : new Error(String(err)));
            return;
          }
        }
        resolve();
      }
    };

    unzipper.onfile = (file) => {
      if (!matchesWhatYouNeed(file.name, whatYouNeed)) return;
      pendingFiles++;
      if (handlers.onEntry) handlers.onEntry(file.name);

      file.ondata = (err, chunk, final) => {
        if (err) {
          settleReject(contextualizeError(err));
          return;
        }
        if (handlers.onData) handlers.onData(file.name, chunk, final);
        if (final) {
          pendingFiles--;
          maybeResolve();
        }
      };

      file.start();
    };

    (async () => {
      try {
        for await (const chunk of chunks) {
          if (settled) return;
          const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
          lastChunk = bytes;
          unzipper.push(bytes, false);
        }
        if (settled) return;
        // A truncated archive: fflate accepts the final push without ever
        // having delivered a complete central directory, so no error fires and
        // the sync path would have rejected. Refuse to report silent success:
        // a real zip ends with the End Of Central Directory record (PK\x05\x06).
        if (!endsWithEocd(lastChunk)) {
          settleReject(new Error(
            "The input ended before a complete zip structure was found — the archive is truncated or not a zip file."
          ));
          return;
        }
        unzipper.push(new Uint8Array(0), true);
        sourceEnded = true;
        maybeResolve();
      } catch (err) {
        settleReject(contextualizeError(err));
      }
    })();
  });
}

module.exports = { streamExtract, chunkBytes };
