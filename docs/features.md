[← Back to README](../README.md)

# Site360 features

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

[← Back to README](../README.md)
