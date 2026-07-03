# NoteShare — Secure Expiring Note Links (PERN-ish / Next.js Full-Stack POC)

A simple note-taking app where any note can be turned into a shareable link that is
**one-time or time-based**, and **public or password-protected**, with accurate
view counting, revocation, and race-condition-safe access.

---

## 1. Tech stack

| Layer          | Choice                                                                 |
|----------------|-------------------------------------------------------------------------|
| Frontend       | Next.js 14 (App Router), TypeScript, Tailwind CSS                     |
| UI components  | Hand-built shadcn/ui-style primitives (Button, Input, Card, Select…)  |
| Backend        | Next.js Route Handlers (`src/app/api/**/route.ts`)                    |
| Database       | PostgreSQL                                                             |
| ORM            | Prisma                                                                  |
| Auth           | Custom email/password + JWT session cookie (via `jose`), `bcryptjs` for hashing |

> The task allowed "Next.js API routes / Route Handlers **or** Hono.js" — I used Route
> Handlers directly so the whole app is one deployable Next.js project with no second
> server process to run/CORS-configure. The API layer is still fully separated in
> `src/app/api/**` and could be lifted into a standalone Hono service later without
> touching the data layer.

---

## 2. Setup instructions

### Prerequisites
- Node.js 18+
- Docker (for the bundled Postgres) — or your own Postgres instance

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Start Postgres (skip if you already have one running)
docker compose up -d

# 3. Configure environment
cp .env.example .env
# Edit .env if you're not using the default docker-compose credentials,
# and set JWT_SECRET to a random string, e.g.:
#   openssl rand -base64 32

# 4. Create the database schema
npx prisma migrate dev --name init

# 5. (optional) seed a demo user: demo@example.com / password123
npm run seed

# 6. Run the app
npm run dev
```

Open http://localhost:3000, register an account (or use the seeded demo user),
create a note from **/notes/new**, and you'll get a share link immediately.

### Test credentials (if you ran `npm run seed`)
- Email: `demo@example.com`
- Password: `password123`

---

## 3. Pages

| Route            | Purpose                                                          |
|-------------------|-------------------------------------------------------------------|
| `/login`          | Email/password login                                             |
| `/register`       | Create an account                                                 |
| `/notes/new`       | Create a note + configure share/access type → generates the link  |
| `/notes/[id]`      | Owner-only view: note content, all share links, revoke button     |
| `/share/[token]`   | Public link viewer: handles public, password, and all error states|

---

## 4. Database schema

```
User
 ├─ id, email (unique), passwordHash, createdAt
 └─ notes: Note[]

Note
 ├─ id, title, content, ownerId → User, createdAt, updatedAt
 └─ shareLinks: ShareLink[]

ShareLink
 ├─ id, token (unique, unguessable)
 ├─ noteId → Note
 ├─ shareType:  ONE_TIME | TIME_BASED
 ├─ accessType: PUBLIC | PASSWORD
 ├─ passwordHash        (bcrypt hash of the auto-generated access key; null for PUBLIC)
 ├─ status:    ACTIVE | USED | EXPIRED | REVOKED
 ├─ expiresAt            (set only for TIME_BASED links)
 ├─ viewCount            (successful views only)
 ├─ failedAttempts, lockedUntil   (brute-force protection)
 └─ accessLogs: AccessLog[]

AccessLog                       (append-only audit trail of every attempt)
 ├─ shareLinkId → ShareLink
 ├─ success (bool), reason ("OK" | "WRONG_PASSWORD" | "EXPIRED" | ...)
 └─ ipAddress, createdAt
```

Full definition: [`prisma/schema.prisma`](./prisma/schema.prisma).

---

## 5. Share link flow

1. **Create note** (`POST /api/notes`) — owner picks `shareType` and `accessType`.
   - A cryptographically random 32-byte token is generated for the URL
     (`/share/<token>`) — this is what makes the link itself unguessable.
   - If `accessType = PASSWORD`, a short random **access key** (e.g. `8K3P-Q7RT`) is
     generated, its **bcrypt hash** is stored, and the **plaintext key is returned to
     the owner exactly once** in the API response (never stored, never retrievable
     again — same pattern as a GitHub personal access token).
2. **Open the link** (`GET /api/share/[token]`):
   - `PUBLIC` link → this request *is* the view. The server validates the link and,
     if valid, atomically records the view (see §8) and returns the note content.
   - `PASSWORD` link → returns only `{ requiresPassword: true, title }`. No content,
     no view increment yet.
3. **Unlock a password link** (`POST /api/share/[token]/unlock` with `{ password }`):
   - Wrong password → `401`, an `AccessLog` row is written, `failedAttempts++`, no
     view-count change.
   - Correct password → same atomic "consume" step as the public flow, then the
     content is returned.
4. **Revoke** (`POST /api/notes/[id]/revoke` with `{ shareLinkId }`, owner only):
   - Flips `status` to `REVOKED`, but only if the link is currently `ACTIVE`
     (`updateMany` with a `status: 'ACTIVE'` guard) — you can't "revoke" a link that
     was already used/expired, and the terminal status/history stays accurate.

---

## 6. Password / access-key generation logic

- `generateAccessKey()` ([`src/lib/crypto.ts`](./src/lib/crypto.ts)) draws 8 random
  bytes from `crypto.randomBytes` and maps them into a 32-character alphabet that
  **excludes visually ambiguous characters** (`0/O`, `1/I/L`), formatted as
  `XXXX-XXXX` so it's easy to read and type from a screen.
- The key is hashed with **bcrypt (10 salt rounds)** before being stored —
  the database never holds a usable plaintext credential, same as a user password.
- The plaintext key is only ever present in the single HTTP response right after
  note creation. If the owner loses it, there's no "forgot password" — they revoke
  the link and issue a new one (deliberately, to avoid a recovery flow that would
  itself become an attack surface).

---

## 7. Expiry logic

- **`ONE_TIME`**: no `expiresAt`. The link is valid until the first successful view
  (public open, or correct password unlock), at which point `status` flips to
  `USED` and every subsequent request is rejected with `410 Gone`.
- **`TIME_BASED`**: `expiresAt` is set at creation (validated to be a real, future
  timestamp). Every read path re-checks `expiresAt <= now()` on access — expiry is
  **enforced live at read time**, not just by a background job, so there's no window
  where an expired link is still servable because a cron job hasn't run yet. A
  lazy write (`status → EXPIRED`) also happens on the next access so the owner's
  dashboard reflects it without needing a scheduled job.

---

## 8. Race-condition handling (the core design decision)

**Problem:** two people (or two tabs) open a `ONE_TIME` link at the same instant.
Naive code does `SELECT link; if (link.active) { markUsed(); return content; }` —
between the `SELECT` and the `UPDATE` there's a window where both requests can read
`active: true` and both "win".

**Fix:** every successful view is recorded with a **single conditional SQL UPDATE**,
never a read-then-write:

```ts
// src/lib/shareLink.ts — consumeShareLink()
const result = await prisma.shareLink.updateMany({
  where: {
    id: link.id,
    status: "ACTIVE",                         // <-- the guard
    ...(shareType === "TIME_BASED"
      ? { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }
      : {}),
  },
  data: {
    viewCount: { increment: 1 },
    status: shareType === "ONE_TIME" ? "USED" : "ACTIVE",
  },
});
// result.count === 1  -> this request won, show the content
// result.count === 0  -> someone else already consumed it (or it expired/was
//                        revoked in between) -> 410 Gone
```

Postgres takes a row lock for the duration of the `UPDATE`. If two `UPDATE`
statements target the same row with `WHERE status = 'ACTIVE'` at the same time, the
database serializes them: the first to commit flips the row to `USED`, and the
second's `WHERE` clause no longer matches anything, so it updates **zero rows** —
which Prisma reports back as `count === 0`, and the app treats that as "already
used". No explicit application-level lock, `SELECT ... FOR UPDATE`, or distributed
lock is needed; the atomicity of a single `UPDATE` statement is what Postgres
already guarantees.

The same function is reused for the password-unlock path, so two people submitting
the *correct* password at the same instant on a one-time link still only let one of
them through — password verification only gates *entry*, the atomic update is what
actually "spends" the link.

I also guarded the client (`/share/[token]` page) against React 18 StrictMode's
dev-only double-effect firing the same `GET` twice on one page load, which would
otherwise burn a one-time link against yourself in development.

---

## 9. View count logic

- `viewCount` only increments **inside** `consumeShareLink()` — i.e. only on the
  same atomic `UPDATE` that gates race conditions. There is no separate "increment
  counter" call anywhere else in the codebase, so it's impossible for count logic
  and access-control logic to drift apart.
- Wrong password, expired, revoked, and already-used attempts never reach
  `consumeShareLink()`, so they never touch `viewCount` — they're rejected earlier
  and (for password attempts) only bump `failedAttempts`.
- Every attempt (success or failure) is additionally written to `AccessLog` for
  an auditable history, separate from the fast-path counter.

---

## 10. Invalidate / revoke logic

`POST /api/notes/[id]/revoke` performs:

```ts
prisma.shareLink.updateMany({
  where: { id: shareLinkId, status: "ACTIVE" },
  data: { status: "REVOKED" },
});
```

Same atomic-update pattern as above: only a currently-`ACTIVE` link can be revoked
(`count === 0` if it was already used/expired/revoked, surfaced as a `409`). Once
`REVOKED`, `checkShareLinkValidity()` rejects the link on every future
`GET`/`unlock` call, before any password check or view increment.

---

## 11. Answers to the required questions

**How do you prevent two users from using a one-time link at the same time?**
By making the "has this been used" check and the "mark it used" write the *same*
atomic database operation (a single conditional `UPDATE ... WHERE status = 'ACTIVE'`),
instead of a separate read followed by a write. Postgres's row-level locking
guarantees only one concurrent `UPDATE` can match and succeed; see §8.

**How do you update view count safely?**
`viewCount: { increment: 1 }` inside that same atomic `UPDATE`, so the increment and
the access-control decision can never disagree, and it's translated to
`view_count = view_count + 1` at the SQL level (not `read value, add 1 in app code,
write value back`), which avoids lost updates under concurrent writers.

**How would this work if 1 million people opened the link?**
For a `PUBLIC` + `TIME_BASED` link (the realistic "goes viral" case — a `ONE_TIME`
link is only ever usable once by definition):
- Reads are cheap and idempotent; the bottleneck is 1M row-locking `UPDATE`s hitting
  one row. In this POC that's fine for demo/moderate traffic, but at real scale I'd:
  - Put the note content behind a **CDN / edge cache** (it doesn't change after
    creation), so most of the 1M requests never hit the app server or DB for content.
  - Decouple the **counter** from the request path: increment a Redis counter
    (`INCR`) synchronously (cheap, in-memory), and flush it to Postgres periodically
    /asynchronously via a queue, instead of writing to Postgres on every single
    request.
  - Add rate limiting / a WAF in front, and horizontally scale the app tier — since
    it's stateless (session is a JWT cookie, not server memory), that's a simple
    add-more-instances change.
  - Use a Postgres **read replica** for the metadata check and only write on the
    (much rarer) status-changing paths.

**How would you prevent brute-force attempts on password-protected links?**
Multiple layers, implemented in [`src/lib/shareLink.ts`](./src/lib/shareLink.ts) and
[`src/lib/rateLimit.ts`](./src/lib/rateLimit.ts):
1. **bcrypt** hashing means each guess costs real CPU time server-side — you can't
   brute-force offline even if the DB leaked, and online guessing is inherently slow.
2. **Per-link lockout**: after 5 wrong attempts, the link locks for 15 minutes
   (`failedAttempts` / `lockedUntil` columns), independent of who's guessing or from
   where.
3. **IP+token rate limiting** on the unlock endpoint (in-memory in this POC — see
   the note in `rateLimit.ts`; swap for Redis/Upstash in a multi-instance deployment)
   as a first line of defense before even hitting bcrypt.
4. The access key itself is an 8-character, 32-symbol-alphabet random string
   (~2^40 possibilities) rather than a user-chosen password, which is already far
   harder to guess than typical human passwords.
5. In production I'd add a CAPTCHA after N failures and structured logging/alerting
   on repeated failures from the same IP across many tokens (credential-stuffing-style
   probing).

---

## 12. Known limitations / what I'd change for production

- **Next.js version**: pinned to the latest patched **14.2.x** release. Next 14 is
  EOL and has several open advisories beyond the critical RCE (which 14.2.35 does
  fix); a full migration to 15/16 involves the `cookies()`/`headers()`/route
  `params` APIs becoming `Promise`-based, which is a larger refactor than fits a
  1-2 day POC. For a real deployment, budget time to upgrade and re-test.
- The in-memory rate limiter in `rateLimit.ts` resets on restart and doesn't
  coordinate across multiple server instances — noted inline, swap for a shared
  store (Redis) before scaling horizontally.
- No email verification / password reset flow (out of scope for this POC).
- `AccessLog` rows are never pruned — fine for a demo, would want retention/archival
  in production.

---

## 13. Project structure

```
src/
  app/
    login/, register/            - auth pages
    notes/new/, notes/[id]/      - note creation & owner detail view
    share/[token]/               - public share viewer
    api/
      auth/{register,login,logout,me}/
      notes/route.ts             - list/create notes
      notes/[id]/route.ts        - get/delete a note
      notes/[id]/revoke/route.ts - revoke a share link
      share/[token]/route.ts     - metadata + PUBLIC consume
      share/[token]/unlock/route.ts - PASSWORD verify + consume
  components/                    - Navbar, ShareLinkList, LogoutButton, ui/*
  lib/
    db.ts                        - Prisma client singleton
    auth.ts / jwt.ts             - session cookie + JWT (split for Edge middleware)
    crypto.ts                    - token & access-key generation, hashing
    shareLink.ts                 - the race-condition-safe core logic
    rateLimit.ts                 - basic brute-force throttling
  middleware.ts                  - protects /notes/** routes
prisma/
  schema.prisma                  - data model
  seed.ts                        - optional demo user
docker-compose.yml                - local Postgres
```
