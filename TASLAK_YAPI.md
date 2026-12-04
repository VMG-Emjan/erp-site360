# Site360 — Draft Structure

Site360 is a web panel for managing residential complexes (sites) and apartment buildings. One deployment serves many
sites: each site manager sees only their own site, while we (the platform) monitor all customers from a separate panel.

This document describes the project's **skeleton**: what each part does, where data comes from and goes to, what is
done, what is demo, and what has not been built. For details, see the document list at the bottom.

> **Glossary (terms used in this document)**
> - **Tenant (kiracı):** A customer using the system — a site, apartment building or management company.
> - **Accrual (tahakkuk):** Charging a debt to a flat (e.g. issuing a "September dues 1.500 ₺" entry).
> - **Entry (fiş):** A single debit/credit record.
> - **Period (dönem):** A month key, such as `2026-09`.
> - **Index (endeks):** The definition that holds dues increase rates (CPI / TÜFE, fixed 10%, etc.).
> - **Demo data:** Presentation data shown on screen that is not connected to the database.

---

## 1. Status summary

| Part | Status |
|---|---|
| Login screen (e-mail + password) and role-based routing | ✅ Working |
| Multi-tenant structure (each site sees only its own data) | ✅ Working, protected by tests |
| Platform panel `/admin` — customer count, size, collection health | ✅ Working |
| Periodic accrual engine (generates dues/expense entries automatically) | ✅ Working, writes to the real database |
| Screens connected to live data | ✅ 20 screens (with the `CANLI VERİ` badge) |
| Remaining ~73 screens | 🟡 Demo — visible and clickable but do not save anything (with the `DEMO VERİ` badge) |
| Platform ledger (subscriptions, invoices billed to us, POS commission, profit/loss) | ❌ Not built — deliberately `BAĞLI DEĞİL` (not connected) in `/admin` |
| Login attempt limit (against brute force) | ❌ Not built |

---

## 2. Big picture

```
  Browser
     │
     ▼
┌──────────────────────────────────────────────┐
│  Cloudflare Worker  (server code runs here)  │
│                                              │
│   Pages (app/)  ──►  Guards (lib/auth)       │
│        │             logged in?              │
│        │             which role?             │
│        ▼                                     │
│   Business logic (lib/accrual, lib/platform) │
│        │                                     │
└────────┼─────────────────────────────────────┘
         ▼
   Cloudflare D1  (SQLite-based database)
```

- On a page request, the server side first checks the session, then reads that site's data from the database and sends
  it to the browser as a single package.
- The browser side is a single application (`Site360App`); navigating the menu does not reload the page, only the
  main area changes.

---

## 3. Who goes where

```
                    /giris   (single login screen)
                        │
                 e-mail + password
                        │
            ┌───────────┴────────────┐
      site manager             platform admin
      (tenant_admin /          (platform_admin,
       tenant_user)             site_id = "_platform")
            │                        │
            ▼                        ▼
      /  Site360 panel           /admin  platform panel
      own site only              summary of all customers
```

| Role | Panel they see | What they cannot see |
|---|---|---|
| `platform_admin` | `/admin` | The sites' panels (cannot write to tenant endpoints → 403) |
| `tenant_admin` / `tenant_user` | `/` (Site360 panel) | `/admin` (redirected back to their own panel), other sites' data |
| Visitor without a session | Only `/giris` | Everything (→ redirected to `/giris`) |

---

## 4. Screen layout

### 4.1 Site360 panel (what the site manager sees)

```
┌────────────┬──────────────────────────────────────────────────┐
│ S Site360  │ ☰  ⌕ Kişi Ara...              ?  🔔  Profil ▾    │ ← top bar
│ YÖNETİM    ├──────────────────────────────────────────────────┤
│            │  Page title + description        [＋ Yeni kayıt] │ ← PageHead
│ GENEL      │                                                  │
│  Anasayfa  │  ┌────────┐┌────────┐┌────────┐┌────────┐        │ ← mini
│  Bildirim  │  │ stat 1 ││ stat 2 ││ stat 3 ││ stat 4 │        │   stats
│  Zeka      │  └────────┘└────────┘└────────┘└────────┘        │
│            │                                                  │
│ YÖNETİM    │  ┌──────────────────────────────── CANLI VERİ ┐   │ ← data source
│  ▸ Notlar  │  │ Filtre ▾  Filtre ▾  Ara...   CSV Excel PDF │   │   badge
│  ▸ Mesken  │  │────────────────────────────────────────────│   │
│  ▸ Çalışan │  │ table rows (5 per page)                    │   │
│ FİNANS     │  │────────────────────────────────────────────│   │
│  ▸ Finans  │  │ 12 kayıttan 1–5      [Önceki] 1 [Sonraki]  │   │
│  ▸ Rapor   │  └────────────────────────────────────────────┘   │
│ OPERASYON  │                                                  │
│  ▸ Site    │                                                  │
│  ▸ İletişim│                                                  │
│  ▸ Banka   │                                                  │
│  ▸ Muhasebe│                                                  │
└────────────┴──────────────────────────────────────────────────┘
  left menu         main area — changes with the screen type
```

On mobile the left menu is hidden and opens with `☰`. (Labels inside the mockup are the Turkish UI texts.)

### 4.2 Platform panel `/admin` (what we see)

```
┌──────────────────────────────────────────────────────────────┐
│ S Site360 PLATFORM                  name / email   [Çıkış]   │
├──────────────────────────────────────────────────────────────┤
│ Müşteri ve gelir paneli                     [＋ Yeni müşteri]│
│ Kayıtlı siteler, büyüklükleri ve tahsilat sağlığı.           │
│                                                              │
│ ┌─ Bizim alacağımız ──── BAĞLI DEĞİL ┐┌─ Müşterilerin ──────┐ │
│ │ subscriptions, invoices, POS fee,  ││ collection health   │ │
│ │ profit/loss → no tables yet, empty ││ tenant / block /    │ │
│ └────────────────────────────────────┘└─────────────────────┘ │
│      ↑ TWO SEPARATE LEDGERS — never merged into one total       │
│                                                              │
│ ┌─ Kayıtlı müşteriler ─────────────────────────────────────┐ │
│ │ Site adı | kullanıcı | blok | bölüm | alacak | tahsilat% │ │
│ └──────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

The "＋ Yeni müşteri" (new customer) form creates the site record and that site's first manager **together** (a site
without a manager would be a dead record that nobody can log in to). "Bizim alacağımız" = what we are owed;
"Müşterilerin tahsilat sağlığı" = customers' collection health.

---

## 5. Screen map

The menu is defined as data in a single file: `app/site360-model.ts`.
**93 screens** in total (3 general + 90 menu screens).

| Section | Menu group | Screens | Live ones |
|---|---|---|---|
| GENEL (general) | — | 3 | Dashboard cards |
| YÖNETİM (management) | Notlar & Liste | 3 | — |
| YÖNETİM | Mesken Tanımlama (unit definitions) | 4 | Kişi (Site Sakini) (resident) |
| YÖNETİM | Çalışan Yönetimi (staff management) | 3 | — |
| FİNANS (finance) | Finansal İşlemler (Gelir 9 · Gider 7 · Tanımlar 10) (income · expense · definitions) | 26 | Bağımsız Gelir Listesi, İcra Takibi, Ödenmemiş Giderler, Tüm Gider Listesi, Detaylı Cari Paneli, **Otomatikleştirme**, **Artış Endeksi Tanımları**, Gelir Türü, Gider Türü |
| FİNANS | Raporlamalar (reports) | 19 | Detaylı Borç Listesi, Gelir Bakiyeleri, Dönemsel Borçlar, Vadesini Geçirenler, Gider Dağılımı, Mesken Finansal Durumu, Cari Borçlar, Gelir Gider Tablosu, Kar-Zarar Endeksi |
| OPERASYON (operations) | Site / Apartman | 5 | — |
| OPERASYON | İletişim (SMS · WhatsApp · E-posta · Anket) (communication) | 19 | — (sending is simulated) |
| OPERASYON | Banka Entegrasyonu (bank integration) | 4 | — |
| OPERASYON | Muhasebe (accounting) | 7 | — |

Which screens are live is written in one place: `app/live-screens.ts`
(`LIVE_TABLE_SCREENS` + `LIVE_REPORT_SCREENS`). Connecting a screen to live data = adding it to this list + writing the
function that converts the data into that screen's table shape.

**How a screen is chosen:** each screen has a `kind` field.
`Site360App.tsx` looks at this kind and puts the right body in the main area:

```
kind = dashboard           → Anasayfa (dashboard)
kind = automation          → Otomatikleştirme (rule list + wizard)
kind = index-definitions   → Artış Endeksi Tanımları (increase index definitions)
kind = report              → Report screen
kind = send / message-...  → Communication screen
kind = bank-*              → Bank screen
kind = account-plan / ...  → Accounting screen
has a form defined         → Form screen (SIMULATION)
everything else            → List screen (table)
```

---

## 6. Folder structure

Hand-written files only. `node_modules/`, `dist/`, `.next/`, `.vinext/`,
`.wrangler/` are build and local runtime output and are not edited.

```
site360/
│
├── app/                          PAGES AND SCREENS
│   ├── page.tsx                  "/" — check the session, open the Site360 panel
│   ├── [...slug]/page.tsx        all other panel addresses (same panel, different screen)
│   ├── giris/                    login screen + form
│   ├── admin/                    platform panel (AdminPanel.tsx)
│   ├── Site360App.tsx            the panel itself: left menu, top bar, screen switcher
│   ├── site360-model.ts          menu tree — name, address and kind of the 93 screens
│   ├── site360-content.ts        demo table/form/report content
│   ├── live-screens.ts           live screen list + data → table conversion
│   ├── live-data.tsx             distributes the data package from the server to the screens
│   ├── ui-kit.tsx                shared parts (heading, badge, form field)
│   ├── screens/                  large screens: Automation, Rule Wizard,
│   │                             Increase Index Definitions
│   ├── globals.css               all styles
│   ├── chatgpt-auth.ts           ChatGPT login left over from the template — UNUSED
│   └── api/                      SERVER ENDPOINTS (see section 9)
│       ├── auth/                 login, logout, initial setup
│       ├── admin/kiracilar/      customer list + new customer
│       └── tahakkuk/             index, rule, preview, run, reverse, collection
│
├── lib/                          BUSINESS LOGIC
│   ├── auth/                     password, session, page guards
│   ├── tenant/                   tenant boundary: owned() / shared()
│   ├── platform/metrics.ts       /admin figures — the ONLY cross-tenant read
│   ├── accrual/                  accrual engine (see section 8)
│   ├── period.ts                 period and time calculation (Europe/Istanbul)
│   ├── d1.ts                     splits bulk writes according to the D1 limit
│   └── format.ts                 money/date formatting
│
├── db/                           DATABASE
│   ├── schema.ts                 all tables
│   ├── migrate.ts                sets up the schema automatically on the first request
│   └── index.ts                  database connection
├── drizzle/                      schema change files (0000, 0001)
│
├── tests/                        AUTOMATED TESTS (see section 10)
├── worker/index.ts               Cloudflare entry point (from the template)
├── outputs/                      release packages (.tar.gz)
├── .openai/hosting.json          hosting settings — points to the REAL live project
├── .dev.vars                     secret keys — not committed to git
│
├── CLAUDE.md                     architecture + rules that must not be broken
├── KURULUM.md                    setup from scratch
└── README.md                     full behaviour of the accrual engine
```

---

## 7. Data model

**11 tables** in three groups. Every customer-owned table has a `site_id` column;
every query is scoped by this column.

```
IDENTITY                  ACCRUAL                          STATE
────────                  ───────                          ─────
tenants  (customers)      index_definitions  (indexes)     system_state
   │                           │                           (last scan,
   ▼                           ▼                            seed version)
users    (logins)         index_rates  (monthly rates)
   │                           │
   ▼                           ▼
sessions (open sessions)  automation_rules  (rules) ──► units (flats)
                               │
                   ┌───────────┼──────────────┐
                   ▼           ▼              ▼
     automation_period_locks  automation_runs  ledger_entries
     (rule+period lock)       (run             (entries — finance
                               history)          screens read from here)
```

| Table | What it holds |
|---|---|
| `tenants` | Customer sites: name, short name, status (trial/active/suspended), plan, contact |
| `users` | People who log in: e-mail, role, password hash |
| `sessions` | Open sessions (not the key in the browser, but its hash) |
| `units` | Flats / independent units: block, door no., resident, owner/tenant, dues group, share ratio (*arsa payı*) |
| `index_definitions` | Increase indexes (TÜFE, SABIT-10) |
| `index_rates` | Monthly rates of an index |
| `automation_rules` | Automatic accrual rules: to whom, how much, how often |
| `automation_period_locks` | "This rule ran this month" lock — prevents charging the same month twice |
| `automation_runs` | Record of each run (whether reversed, with which rate) |
| `ledger_entries` | Generated entries |
| `system_state` | Internal state information |

**Shared data:** Since TÜFE (CPI) is the same for every site, it is a single row and carries
`site_id = "_platform"`. All sites read it; none can change it.

**Two-ledger rule:** `ledger_entries` is the **customer's** ledger (residents' dues
debts). **Our** ledger (subscriptions, invoices, POS commission) does not exist yet.
The two are different money and are never summed on any screen.

---

## 8. Accrual engine — how it works

```
  Index (TÜFE/CPI)       Rule ("Aylık aidat" = monthly dues)
  monthly rates    ◄──── base amount 1.500 ₺, 1st of each month,
       │                 all flats, multiplied by share ratio
       │                        │
       └──────────┬─────────────┘
                  ▼
        Is a period due? (the rule's day of the month, 03:00 Istanbul time)
                  │
                  ▼
        amount = base × (1 + rate₁) × (1 + rate₂) × ...
                  │
                  ▼
   ┌─────────────── one atomic write ───────────────┐
   │  lock (rule+period)  +  run  +  ledger entries │  ← all or nothing
   └────────────────────────────────────────────────┘
                  │
                  ▼
      Finance screens and reports read the entries
```

**Runs are triggered in two ways:**
1. **Catch-up scan:** on every page load (at most once every 5 minutes), any missed
   periods are closed in order. Even if the server is down for months, no period is skipped.
2. **External trigger:** `/api/tahakkuk/run` — an external scheduler calls it with a secret
   key (suggested: the 1st of every month at 03:00).

Both call the same engine; thanks to the lock table, no matter how many times it is
triggered, the same month is written once.

**On the user side:** a rule is set up with a 4-step wizard (basic info → target
flats → amount and increase → scheduling). A **preview** can be done before saving
(it writes nothing). A wrong run can be **reversed**: entries are not deleted, they are
marked cancelled, and a reason is required.

**Layers:**

| File | Role |
|---|---|
| `lib/accrual/engine.ts` | Pure calculation — does not touch the database, so it is tested on its own |
| `lib/accrual/service.ts` | Database reads/writes, atomic runs, reversal |
| `lib/accrual/dto.ts` | Validates data coming from the browser |
| `lib/accrual/snapshot.ts` | The single data package from the server to the screen |
| `lib/period.ts` | All date calculations in Istanbul time (the server runs in UTC) |

---

## 9. Server endpoints (API)

| Endpoint | Who calls it | What it does |
|---|---|---|
| `POST /api/auth/giris` | anyone | Login, sets the session cookie |
| `POST /api/auth/cikis` | logged in | Logout |
| `POST /api/auth/kurulum` | once, with the secret key | Creates the first platform admin, then closes permanently |
| `GET/POST /api/admin/kiracilar` | platform admin | Customer list / new customer |
| `GET /api/tahakkuk/ozet` | site | Data package read by the screens |
| `/api/tahakkuk/endeksler` (+ `/:id`, `/:id/oranlar`) | site | Add/change/delete indexes and rates |
| `/api/tahakkuk/kurallar` (+ `/:id`) | site | Add/change/delete rules |
| `POST /api/tahakkuk/onizleme` | site | Dry run — writes nothing |
| `POST /api/tahakkuk/calistir` | site | Manual run |
| `POST /api/tahakkuk/geri-al` | site | Reverse a run |
| `POST /api/tahakkuk/tahsilat` | site | Mark entries as paid |
| `POST/GET /api/tahakkuk/run` | external scheduler, with the secret key | Scheduled run |

Site endpoints **always** take the tenant identity from the session; a `siteId` sent
with the request is never read anywhere.

---

## 10. Security and tests

**Tenant boundary** — since the database has no row-level security, isolation depends
entirely on the `site_id` condition in queries. Therefore:
- Scoping is not written by hand; it goes through `lib/tenant/scope.ts`
  (`owned()` = own rows only · `shared()` = own + shared TÜFE).
- A test scans the business logic file and verifies that no unscoped query remains.

**Password and session** — passwords are hashed with PBKDF2-SHA256 (210,000 iterations);
the session key in the browser is stored in the database as a hash, not in plain form.
A wrong password and a non-existent user get the same error message.

**Secret keys** — two of them (`TAHAKKUK_TRIGGER_SECRET`,
`ADMIN_BOOTSTRAP_SECRET`), in `.dev.vars`. If not defined, the related endpoint does
not work (503) — fails closed.

**Tests** (`npm test`) — 5 files:

| File | What it verifies |
|---|---|
| `accrual-engine.test.mjs` | Engine calculations: time zone, period, compound rate, rounding, double-billing prevention |
| `tenant-isolation.test.mjs` | Tenant boundary: `site_id` on every table, no unscoped query |
| `d1-limits.test.mjs` | D1's 100-parameter limit and splitting of bulk writes |
| `rendered-html.test.mjs` | A user without a session cannot enter the panel, the login screen opens |
| `password-compat.test.mjs` | The password hash gives the same result in the hosting environment |

---

## 11. Technology

| Tool | What it is for |
|---|---|
| **vinext** | An adaptation of Next.js that runs on Cloudflare — page and routing system |
| **React 19** | Screen components |
| **Tailwind 4** | Styling |
| **Cloudflare Worker** | The cloud environment where the server code runs |
| **Cloudflare D1** | Database (SQLite-based) |
| **Drizzle** | Tool for defining and querying tables in code |
| **Miniflare** | A local emulation of D1 — no account/setup needed locally |
| **OpenAI Sites** | Hosting (publishing) |

Only Node.js 22.13+ is needed to run it: `npm install` → `npm run dev`.

---

## 12. Next work

1. **Platform ledger (Gate 3)** — the screen the customer actually wants.
   The `subscriptions` (subscriptions), `platform_invoices` (invoices we issue) and
   `pos_settlements` (POS deposits / commission / net) tables will be built,
   the POS file will be imported, and the "Bizim alacağımız" (what we are owed) box in `/admin`
   will be filled. **The format of the real POS settlement file is needed before starting.**
2. **Real iyzico connection (Gate 4)** — after the file import.
3. **Connecting the demo screens to live data** — one vertical (dues → collection → report)
   is already real end to end; the remaining ~73 screens are the roadmap.
4. Adding a **login attempt limit**.
5. **Screen tests** — because of the session gate, content tests for the 93 screens cannot be done;
   a Miniflare-backed integration test is needed.
6. **Leftover record** — the `tnt_legacy_demo` site has no user; either a manager should be
   created for it or it should be deleted.

> ⚠️ `.openai/hosting.json` points to the real live project. Publishing irreversibly
> changes the live site — do it only deliberately.

---

## 13. Other documents

| Document | When to read it |
|---|---|
| `CLAUDE.md` | Before changing code — the 9 rules that must not be broken, and the pitfalls |
| `KURULUM.md` | When setting up from scratch — step by step + a 2-minute flow to try |
| `README.md` | Full behaviour of the accrual engine, rate formula, API details |
