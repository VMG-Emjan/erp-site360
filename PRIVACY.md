# Privacy policy

This program is a hosted web service, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → the Site360 deployment on Cloudflare Workers | Every page view and API call | Login e-mail and password (sent once at login, stored only as a PBKDF2 hash), session cookie, and the tenant's site, unit, dues and collection data you enter |
| Worker → Cloudflare D1 database (same Cloudflare account) | Every API call that reads or writes data | The same tenant data, stored in D1 |
| External scheduler → `/api/tahakkuk/run` (optional, operator-configured) | Only if the operator sets one up | A shared secret header; no personal data |

The app loads no third-party scripts, fonts, analytics or trackers, and sends no e-mail or SMS. The hosting platform may add its own sign-in layer (see `app/chatgpt-auth.ts`), in which case that platform receives your user ID, e-mail and name. Cloudflare processes all traffic: [Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/).

---

**Türkçe özet.** Site360 Cloudflare Workers üzerinde çalışan bir web uygulamasıdır; barındırılan bir servis olduğu
için veri ağ üzerinden gider: tarayıcı yalnız kendi Cloudflare Workers dağıtımıyla konuşur, veriler aynı hesaptaki
Cloudflare D1 veritabanında tutulur; üçüncü taraf betik, yazı tipi, analiz aracı, e-posta ya da SMS yok.
