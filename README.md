<div align="center">

<img src="docs/assets/logo.svg" alt="Site360 logo" width="120">

# Site360

**Run every residential complex from one panel, each site sealed off from the others.**

A multi-tenant management SaaS for residential complexes and apartment buildings.<br />
It bills recurring dues indexed to inflation, never twice for the same period, on Cloudflare Workers and D1.

[![CI](https://github.com/VMG-Emjan/erp-site360/actions/workflows/ci.yml/badge.svg)](https://github.com/VMG-Emjan/erp-site360/actions/workflows/ci.yml)
[![Node.js 22.13+](https://img.shields.io/badge/Node.js-22.13%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![React 19](https://img.shields.io/badge/React-19.2-61dafb?style=flat-square&logo=react&logoColor=black)](package.json)
[![TypeScript 5.9](https://img.shields.io/badge/TypeScript-5.9-3178c6?style=flat-square&logo=typescript&logoColor=white)](package.json)
[![Cloudflare Workers + D1](https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-f38020?style=flat-square&logo=cloudflare&logoColor=white)](docs/architecture.md)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle%20ORM-0.45-c5f74f?style=flat-square)](db/schema.ts)
[![Tests](https://img.shields.io/badge/tests-48%20passing-2ea44f?style=flat-square)](docs/testing.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

<sub>**English** · [Türkçe sürüm (Releases)](https://github.com/VMG-Emjan/erp-site360/releases/tag/turkce)</sub>

<a href="#get-started"><img alt="Get started" src="https://img.shields.io/badge/Get%20started-4493F8?style=for-the-badge" height="40"></a> <a href="docs/features.md"><img alt="Features" src="https://img.shields.io/badge/Features-24292f?style=for-the-badge" height="40"></a> <a href="docs/architecture.md"><img alt="How it works" src="https://img.shields.io/badge/How%20it%20works-24292f?style=for-the-badge" height="40"></a>

<br />

<img src="docs/assets/hero.svg" alt="A site manager signs in with a session cookie; the Site360 Worker scopes every query to that site and runs the periodic accrual engine; data lives in Cloudflare D1 with site_id on every tenant row. Results: dues indexed to CPI, no double billing, 20 live screens of 93." width="1000" />

<img src="docs/assets/readme/screen-panel.jpg" alt="The Site360 site manager home page with accrued income, unpaid receivables, a six-month income and expense chart and cash balances." width="800" />

<sub>Real screen: the site manager panel running locally, in its presentation mode with demo figures.</sub>

<sub>One deployment serves many sites; the tenant always comes from the server-side session.</sub>

</div>

## What Site360 does

Site360 is a management panel for residential complexes and apartment buildings. It turns a single-site demo dashboard into a multi-tenant SaaS with three working layers: authentication and
tenant isolation, a platform admin panel for the operator, and a periodic accrual (*tahakkuk*) engine that writes
recurring dues and expenses for each billing period.

The UI is in Turkish and has **93 screens**. **20 of them read live data from D1** (`CANLI VERİ` badge); the rest are
a clickable demo (`DEMO VERİ` badge). The list of live screens is kept in one file, `app/live-screens.ts`.
[All features in detail →](docs/features.md)

| Layer | What it does |
|---|---|
| Login and roles | One login page (`/giris`); `platform_admin` goes to `/admin`, site users go to their own panel |
| Tenant isolation | `site_id` on every tenant row, `owned()` / `shared()` scoping, tenant ID only from the session |
| Platform admin (`/admin`) | All customers with their blocks, units, users and collection rate; **New customer** in one batch |
| Accrual rules | Income or expense, target (all units, block, dues group, unit, counterparty), share ratio, 5 rounding modes |
| Increase indexes | Published (CPI / TÜFE) or fixed contractual rates, compounded from the base amount |
| Runs | 4-step rule wizard, dry-run preview, manual run, history, reversal with a reason |
| Scheduling | 03:00 Europe/Istanbul; catch-up scan on page requests plus a secret-protected external trigger |
| Live screens | Dashboard, automation, index definitions, 8 lists and 9 financial reports, with demo fallback if D1 is down |

## Get started

You need Node.js 22.13 or newer. No Docker, database server or cloud account is needed for local development.

```bash
git clone https://github.com/VMG-Emjan/erp-site360.git
cd erp-site360
npm install
```

The Vite config imports `.openai/hosting.json`, which is not committed. Create it with
`{ "project_id": "", "d1": "DB" }`, then copy the secrets template and set both values to long random strings:

```bash
cp .dev.vars.example .dev.vars
# TAHAKKUK_TRIGGER_SECRET=...   protects the external scheduler endpoint
# ADMIN_BOOTSTRAP_SECRET=...    protects the one-time admin bootstrap endpoint
npm run dev        # usually http://localhost:3000
```

Create the first platform admin once while the server runs, then sign in at `/giris`, open `/admin` and choose
**+ Yeni müşteri** (new customer):

```bash
curl -X POST http://localhost:3000/api/auth/kurulum \
  -H "content-type: application/json" \
  -H "x-kurulum-secret: $ADMIN_BOOTSTRAP_SECRET" \
  -d '{"email":"admin@example.com","password":"<password>","displayName":"Platform Admin"}'
```

Scheduler, database reset, Windows path limits and all scripts: [setup guide](docs/setup.md).
A step-by-step walkthrough is in [KURULUM.md](KURULUM.md).

## Showcases

### Monthly dues that follow CPI

<img src="docs/assets/readme/cpi-dues.svg" alt="The seeded Aylık aidat rule: base 3500, all units, TÜFE index, nearest-10 rounding, monthly on day 1 from 2026-01; next to it the seeded TÜFE monthly rates for 2026-02 to 2026-08 and the compounding formula." width="800" />

<sub>The seeded "Aylık aidat" rule and the TÜFE rates from `lib/accrual/service.ts`.</sub>

Rates are never copied into rules. The amount compounds from the rule's base, `base × Π(1 + rate_i / 100)`,
so editing one rate updates every rule linked to that index. The UI then shows an impact report listing the affected
rules and the periods already written with the old rate; changes are not retroactive. A published index warns about a
month with no rate; a fixed contractual index treats it as 0%.

### No double billing, even under concurrency

<img src="docs/assets/readme/no-double-billing.svg" alt="One atomic db.batch writes the period lock for (rule, period), the run row and the ledger entries together; a second run for the same period fails the UNIQUE constraint and rolls back. Reversal marks entries reversed, needs a reason and releases the lock." width="800" />

A `(rule_id, period)` unique lock row is written in the same `db.batch()` as the run record and its ledger entries.
A concurrent duplicate fails the UNIQUE constraint and the whole batch rolls back; there is no check-then-write race.
Reversal marks entries as `reversed` instead of deleting them and releases the lock so the period can run again.

### Onboard a new site in one step

<img src="docs/assets/readme/new-site.svg" alt="From /admin, New customer creates the tenant and its first admin in one batch. On the first panel load the app applies the schema, seeds 10 units, the SABIT-10 index and 3 rules, generates past periods and marks older entries as paid for the demo." width="800" />

On the manager's first panel load the app applies the schema, seeds 10 units, a fixed `SABIT-10` index and 3 rules,
generates every past period since the rules' start, and marks older entries as paid so the finance screens show a
realistic collection rate. These are demo collections, not real payments.

## How it works

```
Browser ──► Cloudflare Worker (vinext App Router)
              app/          pages + API routes
              lib/auth      session, role guards
              lib/tenant    owned() / shared()  (site_id scoping)
              lib/accrual   engine.ts (pure) → service.ts (D1 I/O)
                 │
                 ▼
            Cloudflare D1 (SQLite) via Drizzle ORM
```

On each panel request the server component checks the session, applies pending migrations, seeds a new tenant,
runs the catch-up scan and passes one data package to the client SPA (`app/Site360App.tsx`).
`lib/accrual/engine.ts` has no database, network or clock access, so the engine is tested without D1.
[Architecture, data model and engineering notes →](docs/architecture.md)

## Quality

- **48 tests in 5 files**, all passing with `npm test` (build, then `node --test tests/*.test.mjs`): accrual engine, rendered HTML and redirects, tenant isolation, D1 parameter limits, password hash compatibility.
- **Continuous integration**: [GitHub Actions](https://github.com/VMG-Emjan/erp-site360/actions/workflows/ci.yml) runs `npm ci`, the linter, the production build and all tests on Node.js 22 for every push and pull request to `main`. It uses no secrets and deploys nothing.
- **Tenant isolation is checked by tests**: every tenant table has `site_id`, `service.ts` is scanned for unscoped queries, and session tokens are never stored raw.
- **Passwords** use PBKDF2-SHA256 with 210,000 iterations and a per-user salt; sessions are `HttpOnly; Secure; SameSite=Lax` cookies whose token is stored only as a SHA-256 digest.
- **Known test gap**: the rendered content of the ~90 panel screens is not covered; it needs a Miniflare-backed integration test. [Test details →](docs/testing.md)

## Known limitations

- This is a working prototype: one vertical (accrual → collection → reports) runs on real data, and **73 of 93 screens use demo data**.
- No payment integration, no platform ledger and no login rate limiting yet.
- No Cloudflare Cron Triggers; exact-time runs need an external scheduler.

Full list in [status and limitations](docs/limitations.md).

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org) (application pending — current releases are unsigned).

Note: Site360 is a web application deployed to Cloudflare Workers. It ships no installable Windows binary, so there is currently nothing to sign.

Every push and pull request to `main` is linted, built and tested in [GitHub Actions](https://github.com/VMG-Emjan/erp-site360/actions/workflows/ci.yml) from the public source. The workflow uses no secrets and has no deploy or signing step.

- Committers and reviewers: [VMG-Emjan](https://github.com/VMG-Emjan)
- Approvers: [VMG-Emjan](https://github.com/VMG-Emjan)

### Privacy policy

This program is a hosted web service, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → the Site360 deployment on Cloudflare Workers | Every page view and API call | Login e-mail and password (sent once at login, stored only as a PBKDF2 hash), session cookie, and the tenant's site, unit, dues and collection data you enter |
| Worker → Cloudflare D1 database (same Cloudflare account) | Every API call that reads or writes data | The same tenant data, stored in D1 |
| External scheduler → `/api/tahakkuk/run` (optional, operator-configured) | Only if the operator sets one up | A shared secret header; no personal data |

The app loads no third-party scripts, fonts, analytics or trackers, and sends no e-mail or SMS. The hosting platform may add its own sign-in layer (see `app/chatgpt-auth.ts`), in which case that platform receives your user ID, e-mail and name. Cloudflare processes all traffic: [Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/).

## Documentation

| Page | Contents |
|---|---|
| [Features](docs/features.md) | Overview, authentication and multi-tenancy, admin panel, accrual engine, live screens |
| [Architecture](docs/architecture.md) | Request and accrual flow, data model, engineering notes, tech stack, project structure |
| [Setup](docs/setup.md) | Local development, first admin, scheduler, database reset, scripts |
| [API](docs/api.md) | Every endpoint with its access level |
| [Testing](docs/testing.md) | Test files and what each one checks |
| [Status and limitations](docs/limitations.md) | What is still a demo or not built |
| [KURULUM.md](KURULUM.md) | Step-by-step setup guide and a 2-minute walkthrough |
| [TASLAK_YAPI.md](TASLAK_YAPI.md) | Architecture overview, screen map, data model |
| [CLAUDE.md](CLAUDE.md) | Invariants and pitfalls for contributors and AI coding agents |
| [Code signing policy](#code-signing-policy) | Signing status, team roles, privacy policy |
| [License](LICENSE) | MIT |
