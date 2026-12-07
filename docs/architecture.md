[← Back to README](../README.md)

# Site360 architecture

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

[← Back to README](../README.md)
