# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by
[SignPath Foundation](https://signpath.org/).

> Status: application submitted to the SignPath Foundation (December 2026). Until it is approved, release
> files are unsigned.

## What is signed

Nothing at the moment. Site360 is a web application deployed to Cloudflare Workers; it ships no installable
binary, so there is no file for SignPath to sign. If a downloadable Windows binary is ever added, only files built
from a tagged commit of <https://github.com/VMG-Emjan/erp-site360> by GitHub Actions will be signed; nothing built
on a developer's own computer will be signed.

## Team roles

| Role | Members |
|---|---|
| Committers and reviewers | [Emircan (VMG-Emjan)](https://github.com/VMG-Emjan) |
| Approvers (approve each signing request) | [Emircan (VMG-Emjan)](https://github.com/VMG-Emjan) |

Multi-factor authentication is required for all team members on GitHub and SignPath.

## Release process

1. Changes are committed to `main` on GitHub; no force pushes.
2. Every push and pull request to `main` is linted, built and tested (48 tests) by the GitHub Actions workflow
   [`.github/workflows/ci.yml`](.github/workflows/ci.yml). The workflow uses no secrets and has no deploy or
   signing step.
3. Deployment to Cloudflare Workers is done by the operator with `wrangler`; it does not produce a downloadable
   file.
4. If a signable binary is added later, it will be built from a tag `v<version>` by GitHub Actions, submitted to
   SignPath, and released only after an approver approves the signing request.

## Privacy policy

This program is a hosted web service, so it necessarily transfers data over the network. Every outbound connection made by the code in this repository:

| Connection | When | Data |
|---|---|---|
| Browser → the Site360 deployment on Cloudflare Workers | Every page view and API call | Login e-mail and password (sent once at login, stored only as a PBKDF2 hash), session cookie, and the tenant's site, unit, dues and collection data you enter |
| Worker → Cloudflare D1 database (same Cloudflare account) | Every API call that reads or writes data | The same tenant data, stored in D1 |
| External scheduler → `/api/tahakkuk/run` (optional, operator-configured) | Only if the operator sets one up | A shared secret header; no personal data |

The app loads no third-party scripts, fonts, analytics or trackers, and sends no e-mail or SMS. The hosting platform may add its own sign-in layer (see `app/chatgpt-auth.ts`), in which case that platform receives your user ID, e-mail and name. Cloudflare processes all traffic: [Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/).

---

**Türkçe özet.** Ücretsiz kod imzalama SignPath.io'dan, sertifika SignPath Foundation'dan (başvuru
beklemede). Site360 Cloudflare Workers üzerinde çalışan bir web uygulaması; indirilen bir program dosyası yok, bu
yüzden şu an imzalanacak dosya da yok. İleride bir Windows programı eklenirse yalnız bu depodaki etiketli
commit'ten GitHub Actions'ın derlediği dosya imzalanır ve her imza isteğini onaylayıcı (Emircan) onaylar.
Uygulama barındırılan bir servis olduğu için veri ağ üzerinden gider: tarayıcı yalnız kendi Cloudflare Workers
dağıtımıyla konuşur, veriler aynı hesaptaki Cloudflare D1 veritabanında tutulur; üçüncü taraf betik, yazı tipi,
analiz aracı, e-posta ya da SMS yok.
