# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.3.1] - 2026-12-10

Hardening release from a full bug hunt — this is the final feature-line release
before the package enters maintenance mode.

### Fixed
- **extractToDir flush race (HIGH)**: the promise resolved before write streams
  flushed, so a freshly extracted file could be missing or truncated the moment
  `await` returned. Per-entry completion promises now gate resolution on the
  actual flush.
- **Silent success on truncated archives (HIGH)**: `extractStream` resolved when
  the input ended mid-archive. It now verifies the End Of Central Directory
  record in the stream tail and rejects otherwise.
- **Write-stream errors crashed the process (MEDIUM)**: no `error` listener on
  write streams meant EACCES/ENOSPC/EISDIR surfaced as `uncaughtException`.
  Errors now reject the `extractToDir` promise.
- **`onEnd` throw left the promise pending forever (MEDIUM)**: now caught and
  surfaced as a rejection.
- **Negative/non-integer `chunkSize` froze the event loop (MEDIUM)**: `chunkBytes`
  now throws a `TypeError` on invalid sizes.
- **`extractToDir` missing from the ESM entry (MEDIUM)**: exported now, matching
  the declared types.
- **Invalid `whatYouNeed` crashed matching (LOW)**: a bare string / RegExp /
  predicate is now accepted in the streaming path, and garbage values match
  nothing instead of throwing `.some is not a function`.
- **README used the wrong (unscoped) package name in three examples.**

### Added
- Regression tests for every fix above (26 → 34 tests).
