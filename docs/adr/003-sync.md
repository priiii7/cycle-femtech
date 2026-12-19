# ADR-003: Sync with optimistic concurrency and client-side three-way merge

**Status:** Accepted · 2026-12-03

## Context

Users log from more than one device, often offline. The server can't read records (ADR-001), so it can't merge them either. We need every device to end up with the same data, with nothing a user logged silently lost.

## Decision

### Server: a dumb, ordered store

- Each record has a `version`. A push says which server version it was based on (`baseVersion`). The server accepts it only if that still matches; otherwise it returns its current copy as a **conflict**. This is optimistic concurrency, the same idea as an HTTP `If-Match`.
- Every write takes a fresh number from one Postgres sequence (`seq`). Pull returns records with `seq` greater than the client's cursor, in order, paged.
- **Pushes for the same user take a transaction-scoped advisory lock.** Without it, a push could commit `seq` 11 while another still holds `seq` 10 uncommitted. A pull in between would move its cursor past 10 and never see that record. A test pauses each push before commit to force this interleaving: without the lock the puller misses records, with it the puller never does.
- Records are keyed by `(userId, id)`, so a user can't overwrite another user's record by reusing its id.

### Client: merge, then push again

- Each local record keeps the **last server copy** it saw (`serverVersion`, `serverBox`). That copy is the common ancestor for merges.
- On conflict, or when a pull brings a newer copy of a record with unpushed local changes, the client decrypts base, local and remote, merges them, and stores the result as a new version based on the server's. The next push is accepted.
- **Merge rules (per field):**
  - Changed on one side only → that side.
  - Changed on both sides → the later edit wins (client clock), with a deterministic tie-break.
  - Symptoms merge per item, so additions and removals on both devices survive.
  - Delete vs. edit: if one side didn't change since base, the other side wins; otherwise the later change wins.
- **Same date logged offline on two devices** creates two records. After pulling, the client merges them into the record with the smaller id and tombstones the other. Every device picks the same winner, and the server's version checks settle any race between devices doing this at once.
- Pull applies records and moves the cursor in one IndexedDB transaction, so a crash can't skip a page.
- All vault writes (local saves and sync) go through one queue, so a save made during a sync can't be overwritten by it.

### Integrity checks the client does for free

Each ciphertext is bound to `(userId, recordId, version, kind)` as AES-GCM associated data. A server that alters ciphertext, relabels an old copy with a new version (replay), or serves one user's record to another causes a decryption failure. The client then **rejects** that record and keeps its own data. Tests cover all three.

## Consequences

- Convergence is tested: two and three devices editing offline, syncing in any order, end with identical data.
- **The client clock decides ties between concurrent edits of the same field.** A device with a badly wrong clock can win or lose those ties. That is acceptable for a personal journal, and it never loses data in fields the other side didn't touch.
- The server can still withhold records or roll a record back to an older copy *with its original version*. Clients would notice only if they had seen the newer version. Fixing this needs a signed, hash-chained log per user; it's out of scope for now.
- `clientUpdatedAt` and `seq` are plaintext metadata. They reveal when a user edits, not what (see the threat model).

## Alternatives considered

- **CRDTs (e.g. Automerge, Yjs)**: merge automatically with strong guarantees, but they add a large dependency and history overhead for records this small. With a few fields per record, explicit three-way merge is easier to reason about and to explain.
- **Last-writer-wins per record**: simplest, but an edit on one device would silently erase a different edit on another. Rejected.
- **Timestamps as the cursor** instead of a sequence: clocks and same-millisecond writes make cursors skip or repeat. Rejected.
