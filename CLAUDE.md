# CLAUDE.md

This file is a guide for Claude Code working in this repository.

## What the project is

Site360 — a management panel for residential complexes (sites) and apartment buildings. **vinext** (Next.js-compatible
App Router) + React 19 + Tailwind 4, running on a Cloudflare Worker and hosted on OpenAI
Sites. The database is Cloudflare D1 (Drizzle ORM).

Most of the application is still **demo data** for presentation purposes. The recently
added **periodic accrual (tahakkuk) engine**, however, writes to the real database. This distinction
is critical: whether a screen is live or demo can be seen from the badge on the screen (`CANLI VERİ` /
`DEMO VERİ`), and the list is defined in one place.

The system is **multi-tenant**: a single deployment serves
many sites. There is a single login gate; the role determines which panel the user
sees.

| Role | `site_id` | Panel |
|---|---|---|
| `platform_admin` | `_platform` | `/admin` — customers, size, collection health |
| `tenant_admin` / `tenant_user` | the tenant's id | `/` — Site360 panel, own site only |

## Commands

```bash
npm install          # requires Node >= 22.13
npm run dev          # local development (Miniflare simulates D1)
npm run build        # build verification
npm test             # build + 47 tests (engine + isolation + D1 limit + render)
npm run lint         # eslint
npm run db:generate  # generate a Drizzle migration when the schema changes
npx tsc --noEmit     # type check
```

`npx tsc --noEmit` gives three old warnings (`cloudflare:workers`, `Fetcher`,
`D1Database` not found). These come from the template; the Workers global types are
not installed; **they are not new errors, do not try to fix them.**

## Architecture

### Screens are dispatched from a single component

[`app/Site360App.tsx`](app/Site360App.tsx) is a single client component and
picks the body based on the `screen.kind` field. The menu and routes are defined as data in
[`app/site360-model.ts`](app/site360-model.ts)
(~90 screens). Demo content is in [`app/site360-content.ts`](app/site360-content.ts).

Routing: `app/page.tsx` and `app/[...slug]/page.tsx` are server components;
they first verify the session with `requireTenantSession`, then read that tenant's accrual
snapshot and pass it to the same SPA with `initialPath`. `/giris` and
`/admin` take precedence over the catch-all route because they are static segments.

### Identity and tenant boundary

| Layer | File | Rule |
|---|---|---|
| Password | `lib/auth/password.ts` | WebCrypto PBKDF2-SHA256. No bcrypt on Workers. |
| Session | `lib/auth/session.ts` | Raw token in the cookie, only the SHA-256 digest in D1. |
| Server component guard | `lib/auth/guard.ts` | `requireTenantSession` / `requirePlatformSession` |
| Route guard | `lib/accrual/http.ts` | `withTenant` / `withPlatform` / `withSession` |
| Scoping | `lib/tenant/scope.ts` | `owned()` = own rows · `shared()` = own + platform |
| Platform metrics | `lib/platform/metrics.ts` | **The only cross-tenant read.** Only behind the platform guard. |

### Accrual engine — layers

| Layer | File | Rule |
|---|---|---|
| Pure core | `lib/accrual/engine.ts` | **No** database, network or global clock. Everything comes from arguments. |
| Period/time | `lib/period.ts` | All time arithmetic in Europe/Istanbul. The server's local time is never used. |
| Persistence | `lib/accrual/service.ts` | D1 reads/writes, atomic runs, reversal, catch-up, seed. |
| Validation | `lib/accrual/dto.ts` | No field coming from the browser is trusted. |
| Presentation data | `lib/accrual/snapshot.ts` | The single package sent from the server to the client. |
| Screen mapping | `app/live-screens.ts` | Converts live data into the existing `TableConfig`/`ReportConfig` shape. |

When writing new logic: **calculation goes into `engine.ts`, side effects into `service.ts`**.
As long as the engine stays pure, it can be tested without a database with
`tests/accrual-engine.test.mjs`.

## Invariants you must not break

0. **The tenant ID always comes from the session.** Do not read `siteId` from the request body,
   query string or cookie. Every tenant-owned query is scoped with
   `owned()`/`shared()`; a single unscoped query leaks one site's financial data
   to another. `tests/tenant-isolation.test.mjs` scans
   `service.ts` and verifies that no unscoped query remains — when you add a new
   tenant table, update the `TENANT_TABLES` list.

1. **Double accrual must be impossible.** In the `automation_period_locks` table,
   `(rule_id, period)` is unique, and the lock row is written in the **same
   `db.batch()`** as the entries. A concurrent second call rolls back the whole
   batch with a UNIQUE violation. Do not replace this with "query first, then write" — that opens a race.

2. **All PKs are app-generated UUID strings.** In a D1 batch you
   cannot carry a `RETURNING id` result to the next statement; atomicity depends
   on this. Do not add `autoIncrement`.

3. **The period key is computed in Europe/Istanbul.** Use `periodOf(date)`,
   not `date.getMonth()`. Workers run in UTC; 31 August 21:30 UTC =
   1 September in Istanbul.

4. **Reversal does not delete entries.** It marks them `reversed` and drops the lock. The audit trail
   is kept; the finance screens already exclude `reversed` records.

5. **Rates are not copied into rules.** A rule holds `index_id` and computes the amount from
   `index_rates` every time. Writing the rate into the rule destroys the "update in one place"
   feature.

6. **Rate changes are not retroactive.** Entries already written do not change; the screen
   says which periods are stale. Do not silently rewrite history.

7. **The external trigger fails closed.** If `TAHAKKUK_TRIGGER_SECRET` is not defined,
   `/api/tahakkuk/run` returns 503. Do not read the key from the query string — query
   strings end up in access logs.

8. **Screens do not crash without D1.** `buildSnapshot` catches the error and
   returns `emptySnapshot(reason)`; screens fall back to demo data, and the accrual screens
   show a warning stating the reason. The tests verify this behaviour.

## Pitfalls

- **D1 accepts at most 100 bound parameters per statement.** The limit is the number of
  PARAMETERS, not rows: a 10-row bulk INSERT into a 10-column table is already
  at the ceiling. When exceeded, the error is `too many SQL variables` and the whole
  `db.batch()` fails — the panel returns 200 but opens completely empty. Adding a column
  to a table can break a seemingly unrelated bulk write. Multi-row writes
  and long `IN (...)` lists are split with `chunkForD1` in `lib/d1.ts`;
  the calculation is pinned by `tests/d1-limits.test.mjs`.
- **Catch-up is forced for a newly seeded tenant.** The catch-up throttle
  (`CATCH_UP_THROTTLE_MS`) may have been written before the rules; in that case the new
  tenant's panel looks empty for 5 minutes even though it has rules. `buildSnapshot`
  passes `force` to `ensureCatchUp` if the seed actually ran.
- **`ALTER TABLE` is not idempotent.** `db/migrate.ts` rewrites `CREATE`/`DROP`
  statements to `IF [NOT] EXISTS`, but `ALTER TABLE ADD COLUMN` does not
  accept this. Because two concurrent requests can start the same migration, errors meaning
  "already applied" (`duplicate column name` etc.) are swallowed;
  every other error is rethrown.
- **SQLite does not accept `ADD COLUMN ... NOT NULL` without a default.** drizzle-kit
  generates this and the migration fails on the first row. You need to set a DEFAULT by hand and then
  backfill with UPDATE; the TypeScript schema stays without a default so that
  the INSERT type keeps requiring `site_id`. Example: `drizzle/0001_*.sql`.
- **`cloudflare:workers` is not imported statically.** It cannot be resolved in Node (in tests)
  and crashes the whole module graph. `db/index.ts` and `lib/accrual/env.ts`
  lazy-load it with a dynamic import. That is why `getDb()` is `async`.
- **Imports inside `lib/` use the `.ts` extension** (`../period.ts`). Reason:
  so that `node --test` can run the engine tests directly. `allowImportingTsExtensions`
  is enabled in `tsconfig.json` for this.
- **The schema is applied automatically.** `db/migrate.ts` bundles the `drizzle/*.sql` files
  at build time and runs the ones not yet applied (tracked with the `_migrations`
  table). Since this template does not use `wrangler.jsonc`, there is no other mechanism
  that sets up the schema locally.
- **Cron triggers cannot be defined.** `.openai/hosting.json` only accepts
  `project_id`/`d1`/`r2`. Exact-time runs come from the external trigger;
  the catch-up scan closes any missing period on every page request.
- **Demo collections are fabricated data.** `ensureDemoCollections` marks some past
  entries as paid; the engine does not generate payments by itself.
  There is no real collection integration.
- **`.simulation-pill` is hidden in one place** (inside `.bank-hero`, on mobile).
  If the badge is not visible, check the CSS first.

## External action gate

In this repository, **do not run `deploy` / `publish` commands on your own.**
The `project_id` in `.openai/hosting.json` points to a real Sites project,
and publishing irreversibly changes the live site. Publishing is done
only when the user explicitly asks for it in that session.

Likewise, the `.dev.vars` file holds secret keys, is ignored by git,
and its contents are never written to any output, log or commit. There are two keys,
and both fail closed: `TAHAKKUK_TRIGGER_SECRET`
(`/api/tahakkuk/run`) and `ADMIN_BOOTSTRAP_SECRET` (`/api/auth/kurulum`).
The setup endpoint also closes permanently once the first platform admin
has been created.

## Not built yet — do not invent it

- **There is no platform ledger.** Subscription, invoices billed to us, POS commission and
  profit/loss tables have not been built. That is why the "Bizim alacağımız" (what we are owed) box in `/admin`
  is deliberately in the `BAĞLI DEĞİL` (not connected) state. Before writing figures there,
  build the `subscriptions` / `platform_invoices` / `pos_settlements` tables.
- **Screen HTML verification was lost.** Because the panel requires a session and the Node test
  environment has no D1, render tests for the ~90 screens cannot be done;
  `tests/rendered-html.test.mjs` now verifies the session gate and the login screen.
  Real screen coverage requires a Miniflare-backed integration test.
- **Login attempts are not limited.** There is no rate limit against brute-force attempts;
  there is a uniform error message that does not leak user enumeration and a constant-time
  password comparison, but no attempt counter.

## Detailed documentation

The full behaviour of the accrual engine, API endpoints, data model and setup steps are in
[`README.md`](README.md) → the "Periodic accrual engine" section. For a new
setup, see [`KURULUM.md`](KURULUM.md).
