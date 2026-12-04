# Site360: multi-tenant property management SaaS

> 🇹🇷 **Türkçe sürüm:** Bu projenin Türkçe belgeli hâli [Releases → Türkçe sürüm](https://github.com/VMG-Emjan/erp-site360/releases/tag/turkce) altında. *(A Turkish-language edition is available under Releases.)*

Site360 is a management panel for residential complexes and apartment buildings. One deployment serves many sites, and each site's managers see only their own data. It runs on [vinext](https://github.com/cloudflare/vinext) (a Next.js-compatible App Router on Vite) on Cloudflare Workers, with Cloudflare D1 and Drizzle ORM.

<!-- TODO: add screenshot / demo GIF here -->

## Overview

The project turns a single-site demo dashboard into a multi-tenant SaaS. It has three working layers:

1. **Authentication and tenant isolation.** One email/password login page sends each user to a panel based on role. Every tenant-owned row carries a `site_id`, and the tenant ID always comes from the server-side session.
2. **Platform admin panel (`/admin`).** The operator sees all registered customers, their size (blocks, units, users) and how much of what they billed has been collected.
3. **Periodic accrual engine.** This generates recurring dues and expense entries (accruals, *tahakkuk*) for each billing period. Amounts are indexed to inflation (CPI / TÜFE) or to fixed contractual increases. A unique period lock written atomically with the entries prevents double billing.

The UI is in Turkish and has 93 screens (3 general screens plus 90 menu screens defined in `app/site360-model.ts`). **20 of them read live data from D1** and carry a `CANLI VERİ` (live data) badge. The rest are a clickable demo with a `DEMO VERİ` badge. The list of live screens is kept in one file, `app/live-screens.ts`.

## Features

### Authentication and multi-tenancy
- One login page (`/giris`). `platform_admin` users go to `/admin`, and `tenant_admin` / `tenant_user` users go to their site's panel at `/`.
- Passwords are hashed with PBKDF2-SHA256 (210,000 iterations, per-user salt, iteration count stored on each record) using `@noble/hashes`, because bcrypt/argon2 native modules are not available on Workers. Hashes are compared in constant time.
- Login returns the same error message for "unknown user" and "wrong password".
- Sessions use a random token in an `HttpOnly; Secure; SameSite=Lax` cookie. Only the SHA-256 digest of the token is stored in D1, and sessions expire after 7 days.
- Tenant scoping goes through two helpers in `lib/tenant/scope.ts`:
  - `owned()` returns only the tenant's own rows.
  - `shared()` returns the tenant's rows plus platform-wide reference rows.
- The tenant ID is never read from the request body, query string or a client-supplied cookie value.
- Shared reference data (the CPI index) is stored once under a `_platform` sentinel scope. All tenants can read it, and tenants get a 403 if they try to change it.
- The first platform admin is created through a one-time bootstrap endpoint that has three gates:
  - 503 if no secret is configured.
  - 401 if the secret is wrong.
  - 409 permanently once an admin exists.

### Platform admin panel
- Lists every tenant with its unit, block and user counts, resident receivables and collection rate. These cross-tenant aggregates live in `lib/platform/metrics.ts`, run only behind the platform guard, and return totals only, not resident rows.
- **New customer** creates the tenant and its first admin user in one batch.
- The operator's own ledger (subscriptions, invoices, POS commission) is a separate, deliberately unconnected panel. It is never added into tenant figures.

### Periodic accrual engine
- **Rules** define:
  - direction (income or expense)
  - target: all units, a block, a dues group, a single unit, or a counterparty account
  - base amount, with an optional share-ratio (*arsa payı*) multiplier
  - rate source: none, an index, or a manual rate
  - rounding: 5 modes
  - frequency: monthly, quarterly or yearly
  - day of month, start and end period
  - a description template (`{donem} {kural} {blok} {kapi} {sakin} {tutar}`)
- **Increase indexes** come in two kinds:
  - *published* (for example CPI): a month with no rate entered produces a warning.
  - *fixed* (contractual): a month with no rate counts as 0%.
- Rates compound from the rule's base amount:
  `amount(period) = base × Π(1 + rate_i / 100)` for `start < i ≤ period`.
- Rates are never copied into rules, so editing one rate updates every rule linked to that index. The UI then shows an impact report listing affected rules and the periods that were already written with the old rate. Rate changes are not retroactive.
- **4-step rule wizard**, **preview** (a dry run that writes nothing), manual run, run history and **reversal**. Reversal marks entries as `reversed` instead of deleting them, requires a reason and releases the period lock so the period can run again.
- **Scheduling:** an accrual runs on the rule's day at 03:00 Europe/Istanbul. All period and time math uses the IANA time zone because Workers run in UTC. There are two triggers:
  - A **catch-up scan** on page requests, throttled to once every 5 minutes per tenant, closes every period whose run moment has passed. Periods are not skipped even after long downtime.
  - An **external trigger** (`/api/tahakkuk/run`) for exact timing. It needs a shared secret sent in a header and fails closed (503) when no secret is configured.
- **No double billing.** A `(rule_id, period)` unique lock row is written in the same `db.batch()` as the run record and its ledger entries. A concurrent duplicate fails the UNIQUE constraint and the whole batch rolls back. There is no check-then-write race.

### Live screens
The live screens are:
- dashboard cards
- the automation screen and the index definitions screen
- 8 list screens: residents, income list, expenses, unpaid expenses, counterparty panel, income/expense types, enforcement
- 9 financial reports: debt detail, income balances, periodic debts, overdue, expense distribution, unit finances, counterparty debts, income vs. expense, profit/loss

If D1 is unavailable, the live screens do not crash. They fall back to demo data, and the accrual screens show the reason.

## How it works

```
  Browser
     │
     ▼
┌───────────────────────────────────────────────────────┐
│ Cloudflare Worker (vinext App Router)                 │
│                                                       │
│  app/  pages + API routes                             │
│     │                                                 │
│     ▼                                                 │
│  lib/auth     session? role?  ── requireTenantSession │
│     │                            withTenant/withPlatform
│     ▼                                                 │
│  lib/tenant   owned() / shared()  (site_id scoping)   │
│     │                                                 │
│     ▼                                                 │
│  lib/accrual  engine.ts (pure) → service.ts (D1 I/O)  │
└─────┼─────────────────────────────────────────────────┘
      ▼
  Cloudflare D1 (SQLite) via Drizzle ORM
```

On each panel request, the server component checks the session and builds that tenant's snapshot. In order, it:

1. applies pending migrations
2. seeds a new tenant
3. runs the catch-up scan
4. passes a single data package to the client SPA (`app/Site360App.tsx`), which picks the screen body by `screen.kind`.

Accrual flow:

```
 Index (CPI) monthly rates ◄── Rule ("Monthly dues": base, day, targets, share ratio)
            └──────────────┬──────────────┘
                           ▼
        Is a period due? (rule day, 03:00 Europe/Istanbul)
                           ▼
        amount = base × Π(1 + rate_i)  → rounding → per-unit entries
                           ▼
   ┌──────────── one atomic db.batch() ─────────────┐
   │ period lock (rule, period) + run row + entries │  all or nothing
   └────────────────────────────────────────────────┘
                           ▼
          Finance screens and reports read ledger_entries
```

`lib/accrual/engine.ts` has no database, network or global clock access; every input is an argument. This keeps the engine testable without D1. Side effects live in `lib/accrual/service.ts`.

### Data model
There are 11 tables in `db/schema.ts`:

| Area | Tables |
|---|---|
| Identity | `tenants`, `users`, `sessions` |
| Accrual | `units`, `index_definitions`, `index_rates`, `automation_rules`, `automation_period_locks`, `automation_runs`, `ledger_entries` |
| State | `system_state` (last catch-up, seed version) |

### Engineering notes
- **App-generated UUID primary keys.** D1 can only make several statements atomic through `db.batch()`, and inside a batch you cannot pass a `RETURNING id` result to the next statement.
- **A `_platform` sentinel instead of NULL** for shared rows. SQLite treats NULLs as distinct in unique indexes, which would quietly allow duplicate "global" rows.
- **D1's 100 bound-parameter limit per statement.** Multi-row inserts and long `IN (...)` lists are split by `chunkForD1` (`lib/d1.ts`). Exceeding the limit previously made a new tenant's panel load empty.
- **Migrations are applied on the first request** by `db/migrate.ts`. Local Miniflare D1 starts empty and the template has no `wrangler.jsonc`. `CREATE`/`DROP` statements are rewritten to `IF [NOT] EXISTS`, and "already applied" errors from concurrent `ALTER TABLE` calls are ignored. Any other error is rethrown.
- **`cloudflare:workers` is imported dynamically**, so the same modules also load under `node --test`.

## Tech stack

| Layer | Tools |
|---|---|
| Framework | vinext (Next.js-compatible App Router on Vite), React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Runtime | Cloudflare Workers (`@cloudflare/vite-plugin`, Wrangler), with Miniflare simulating D1 locally |
| Database | Cloudflare D1 (SQLite), Drizzle ORM, drizzle-kit |
| Security | WebCrypto, `@noble/hashes` (PBKDF2-SHA256) |
| Tooling | ESLint, Node's built-in test runner (`node:test`) |

The project started from a vinext starter template for OpenAI Sites hosting (`@openai/sites-vite-plugin`).

## Getting started

Requirements: Node.js 22.13 or newer. No Docker, database server or cloud account is needed for local development.

```bash
npm install
```

The Vite config imports `.openai/hosting.json`, which is not committed. Create it for local development:

```json
{ "project_id": "", "d1": "DB" }
```

Copy the secrets template and set both values to long random strings. `.dev.vars` is git-ignored.

```bash
cp .dev.vars.example .dev.vars
# TAHAKKUK_TRIGGER_SECRET=...   protects the external scheduler endpoint
# ADMIN_BOOTSTRAP_SECRET=...    protects the one-time admin bootstrap endpoint
```

Start the dev server:

```bash
npm run dev        # usually http://localhost:3000
```

Create the first platform admin. Run this once while the server is running. Passwords need at least 10 characters, including a letter and a digit.

```bash
curl -X POST http://localhost:3000/api/auth/kurulum \
  -H "content-type: application/json" \
  -H "x-kurulum-secret: $ADMIN_BOOTSTRAP_SECRET" \
  -d '{"email":"admin@example.com","password":"<password>","displayName":"Platform Admin"}'
```

Then:

1. Sign in at `/giris` and open `/admin`.
2. Choose **+ Yeni müşteri** (new customer) to create a site and its first manager.
3. Sign in as that manager.

On the manager's first panel load, the app:

- applies the schema.
- seeds the tenant with sample data: 10 units, a fixed `SABIT-10` index and 3 rules.
- generates every past period since the rules' start.
- marks older entries as paid so the finance screens show a realistic collection rate. These are demo collections, not real payments.

To call the external scheduler (suggested cron: `0 3 1 * *`, Europe/Istanbul):

```bash
curl -X POST http://localhost:3000/api/tahakkuk/run \
  -H "x-tahakkuk-secret: $TAHAKKUK_TRIGGER_SECRET"
# GET with "authorization: Bearer <secret>" also works for GET-only schedulers
```

To reset the local database, delete its state and restart:

```bash
rm -rf .wrangler/state/v3/d1
```

On Windows, keep the project in a short path. Deep paths can exceed the 260-character limit for the local D1 file.

| Script | Purpose |
|---|---|
| `npm run dev` | Local development server |
| `npm run build` | Production build (vinext) |
| `npm start` | Serve the build |
| `npm test` | Build, then run `node --test tests/*.test.mjs` |
| `npm run lint` | ESLint |
| `npm run db:generate` | Generate Drizzle migrations after schema changes |

## API

| Endpoint | Access | Purpose |
|---|---|---|
| `POST /api/auth/giris` | public | Log in and set the session cookie |
| `POST /api/auth/cikis` | session | Log out |
| `POST /api/auth/kurulum` | bootstrap secret | Create the first platform admin (one time) |
| `GET/POST /api/admin/kiracilar` | platform admin | List tenants / create a tenant and its admin |
| `GET /api/tahakkuk/ozet` | tenant | Snapshot read by the screens |
| `GET/POST /api/tahakkuk/endeksler` | tenant | List / create indexes |
| `PATCH/DELETE /api/tahakkuk/endeksler/:id` | tenant | Update / delete an index (delete is refused while rules use it) |
| `POST/DELETE /api/tahakkuk/endeksler/:id/oranlar` | tenant | Upsert / delete a period rate, returns an impact report |
| `GET/POST /api/tahakkuk/kurallar` | tenant | List / create rules |
| `PATCH/DELETE /api/tahakkuk/kurallar/:id` | tenant | Update / delete a rule (with run history it needs `?force=1`, which reverses its entries and removes its runs) |
| `POST /api/tahakkuk/onizleme` | tenant | Dry run that writes nothing |
| `POST /api/tahakkuk/calistir` | tenant | Manual run (one rule, or all pending) |
| `POST /api/tahakkuk/geri-al` | tenant | Reverse a run (reason required) |
| `POST /api/tahakkuk/tahsilat` | tenant | Mark open entries as collected |
| `POST/GET /api/tahakkuk/run` | trigger secret | External scheduler, runs all active tenants |

## Project structure

```
app/
  page.tsx, [...slug]/page.tsx   session-gated server entry points for the panel
  Site360App.tsx                 client SPA: sidebar, top bar, screen switcher
  site360-model.ts               menu tree (93 screens, path + kind)
  site360-content.ts             demo table/form/report content
  live-screens.ts                which screens are live + data→table mapping
  screens/                       AutomationScreen, RuleWizard, IndexDefinitionsScreen
  giris/  admin/                 login page, platform admin panel
  api/auth  api/admin  api/tahakkuk
lib/
  accrual/                       engine (pure), service (D1), dto, snapshot, http guards
  auth/                          password, session, server-component guards
  tenant/                        owned() / shared() scoping
  platform/metrics.ts            cross-tenant aggregates for /admin
  period.ts                      Europe/Istanbul period arithmetic
  d1.ts                          D1 bound-parameter chunking
db/                              Drizzle schema, migration runner, connection
drizzle/                         SQL migrations (0000, 0001)
tests/                           node:test suites
worker/index.ts                  Cloudflare Worker entry
```

## Testing

```bash
npm test
```

There are 48 test cases in 5 files:

| File | Tests | What it checks |
|---|---|---|
| `accrual-engine.test.mjs` | 22 | Pure engine without a database: time-zone boundaries, period arithmetic, frequency alignment, catch-up, idempotency, compound rates, missing-rate warnings, rounding, target selection, share ratio, description templates |
| `rendered-html.test.mjs` | 10 | Unauthenticated requests are redirected and receive no tenant data, the login page renders, return-path validation, snapshot requires a tenant ID, new tenants skip the catch-up throttle, menu IDs and paths are unique and do not collide with `/giris` or `/admin` |
| `tenant-isolation.test.mjs` | 8 | Every tenant table has `site_id`; scans `service.ts` source for unscoped tenant queries; routes take scope from the session; session tokens are never stored raw |
| `d1-limits.test.mjs` | 7 | `chunkForD1` stays under the 100-parameter limit without losing or duplicating rows |
| `password-compat.test.mjs` | 1 | The `@noble/hashes` derivation matches WebCrypto PBKDF2 records |

Known gap: the panel requires a session, and the Node test environment has no D1. Because of that, the rendered content of the ~90 panel screens is not covered. A Miniflare-backed integration test would be needed.

## Status and limitations

This is a working prototype. One vertical runs end to end on real data: accrual → collection → reports. Everything else is still a demo:

- **73 of 93 screens use demo data.** Forms are simulated, and the SMS/WhatsApp/e-mail sending, bank integration and accounting screens do not perform real actions.
- **No platform ledger.** Subscriptions, operator invoices and POS commission tables are not built. The matching `/admin` panel is intentionally labelled as not connected.
- **No payment integration.** Collections are either seeded demo data or marked manually through `/api/tahakkuk/tahsilat`.
- **No login rate limiting** or attempt counter.
- **The external trigger only runs tenants whose status is `active`.** Tenants created from `/admin` start as `trial`, and there is no UI to change their status, so they are accrued only by the on-request catch-up scan.
- **No Cloudflare Cron Triggers.** The hosting layer cannot configure them, so exact-time runs need an external scheduler.
- **Template leftovers.** `app/chatgpt-auth.ts` and `examples/d1/` come from the starter template and are unused.

## Further documentation

- [KURULUM.md](KURULUM.md): step-by-step setup guide and a 2-minute walkthrough
- [TASLAK_YAPI.md](TASLAK_YAPI.md): architecture overview, screen map, data model
- [CLAUDE.md](CLAUDE.md): invariants and pitfalls for contributors and AI coding agents
