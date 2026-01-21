# Patient Form – Concurrency-Safe Autosave & File Push

## Goal
Build an autosave form with file upload and asynchronous push flow, while **preventing data overwrites** when multiple actors update the same logical entity concurrently.

The system handles concurrent writes from:
- A client (frequent autosave + file selection)
- A server-side automation process (file push lifecycle)

---

## Core Principle – Preventing Data Overwrites (Most Important)

### Atomic, Targeted Updates (Primary Protection)

The strongest protection mechanism in this system is **atomic, field-level updates**.

Instead of replacing whole documents, every write:
- Updates **only the specific fields that changed**
- Uses MongoDB atomic operators (`$set`, `$inc`, positional `$`, `arrayFilters`)
- Never touches unrelated data

Examples:
- Autosave updates only `formData.*`
- File selection updates only `files.$.push.*`
- Automation updates only `files.$.push.state`

Because MongoDB guarantees atomicity per update operation:
- Client autosave cannot overwrite file states
- Automation cannot overwrite form edits
- Parallel writers safely coexist on the same document

> This is the **primary defense** against lost updates.

---

### Optimistic Concurrency Control (Secondary Protection)

On top of atomic updates, the system uses **versioning** as a safety net:

- `formVersion` – protects concurrent form edits
- `fileVersion` – protects concurrent updates to the same file

Each write includes an `expectedVersion`:
- If the version mismatches → `409 Conflict`
- The client reloads the latest server state

This prevents **simultaneous edits of the same logical entity** from silently overwriting each other.

---

## File State Model

Each file has two independent dimensions:

- **Storage**
  - `missing`
  - `uploaded`

- **Push (external system)**
  - `not_requested`
  - `queued`
  - `in_progress`
  - `succeeded`
  - `failed`

This separation makes it explicit whether a file:
- Exists internally
- Was successfully pushed externally

---

## Current Status

Due to time constraints:
- The system is not fully production-hardened
- Automation is simulated (no real job queue)
- Some edge-case UX flows can be improved

However, the **data model and concurrency guarantees are solid** and scalable.

---

## Future Improvement – Split into Two Collections

Given more time, I would consider splitting the model into two MongoDB collections:

- **Forms**
  - Form fields
  - `formVersion`

- **Files**
  - One document per file
  - Push lifecycle
  - `fileVersion`

Benefits:
- Stronger isolation between form edits and file processing
- Smaller documents and simpler updates
- Better scalability for large file volumes

The current single-document approach was chosen to keep the assignment focused, but the design naturally evolves toward this separation.

---

## Key Takeaway

The system prevents data overwrites primarily through:
- **Atomic, minimal updates**
- **Clear ownership of state transitions**
- **Explicit conflict handling**

Optimistic locking supports this design, but **atomic updates are the foundation**.
