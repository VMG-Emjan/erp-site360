[← Back to README](../README.md)

# Site360 testing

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

[← Back to README](../README.md)
