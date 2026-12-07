[← Back to README](../README.md)

# Site360 status and limitations

## Status and limitations

This is a working prototype. One vertical runs end to end on real data: accrual → collection → reports. Everything else is still a demo:

- **73 of 93 screens use demo data.** Forms are simulated, and the SMS/WhatsApp/e-mail sending, bank integration and accounting screens do not perform real actions.
- **No platform ledger.** Subscriptions, operator invoices and POS commission tables are not built. The matching `/admin` panel is intentionally labelled as not connected.
- **No payment integration.** Collections are either seeded demo data or marked manually through `/api/tahakkuk/tahsilat`.
- **No login rate limiting** or attempt counter.
- **The external trigger only runs tenants whose status is `active`.** Tenants created from `/admin` start as `trial`, and there is no UI to change their status, so they are accrued only by the on-request catch-up scan.
- **No Cloudflare Cron Triggers.** The hosting layer cannot configure them, so exact-time runs need an external scheduler.
- **Template leftovers.** `app/chatgpt-auth.ts` and `examples/d1/` come from the starter template and are unused.

[← Back to README](../README.md)
