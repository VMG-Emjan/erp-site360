[← Back to README](../README.md)

# Site360 setup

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

[← Back to README](../README.md)
