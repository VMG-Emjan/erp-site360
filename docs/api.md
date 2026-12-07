[← Back to README](../README.md)

# Site360 API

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

[← Back to README](../README.md)
