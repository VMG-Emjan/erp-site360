# CLAUDE.md

Bu dosya, bu depoda çalışan Claude Code için rehberdir.

## Proje nedir

Site360 — site ve apartman yönetimi paneli. **vinext** (Next.js uyumlu App
Router) + React 19 + Tailwind 4, Cloudflare Worker üzerinde çalışır, OpenAI
Sites üzerinde barındırılır. Veritabanı Cloudflare D1 (Drizzle ORM).

Uygulamanın büyük kısmı hâlâ sunum amaçlı **demo veridir**. Yakın zamanda
eklenen **periyodik tahakkuk motoru** ise gerçek veritabanına yazar. Bu ayrım
kritik: bir ekranın canlı mı demo mu olduğu ekrandaki rozetten (`CANLI VERİ` /
`DEMO VERİ`) anlaşılır ve liste tek yerde tanımlıdır.

Sistem **çok kiracılıdır (multi-tenant)**: tek kurulum birden çok siteye
hizmet eder. Tek giriş kapısı vardır; rol, kullanıcının hangi paneli
göreceğini belirler.

| Rol | `site_id` | Panel |
|---|---|---|
| `platform_admin` | `_platform` | `/admin` — müşteri, büyüklük, tahsilat sağlığı |
| `tenant_admin` / `tenant_user` | kiracının id'si | `/` — Site360 paneli, yalnız kendi sitesi |

## Komutlar

```bash
npm install          # Node >= 22.13 gerekir
npm run dev          # yerel geliştirme (Miniflare D1 simüle edilir)
npm run build        # derleme doğrulaması
npm test             # build + 47 test (motor + izolasyon + D1 sınırı + render)
npm run lint         # eslint
npm run db:generate  # şema değişince Drizzle migration üret
npx tsc --noEmit     # tip kontrolü
```

`npx tsc --noEmit` üç eski uyarı verir (`cloudflare:workers`, `Fetcher`,
`D1Database` bulunamadı). Bunlar şablondan gelir, Workers global tipleri
yüklü değildir; **yeni hata değildir, düzeltme girişimi yapma.**

## Mimari

### Ekranlar tek bileşenden dağıtılır

[`app/Site360App.tsx`](app/Site360App.tsx) tek bir istemci bileşenidir ve
`screen.kind` alanına göre gövdeyi seçer. Menü ve rotalar
[`app/site360-model.ts`](app/site360-model.ts) içinde veri olarak tanımlıdır
(~90 ekran). Demo içerik [`app/site360-content.ts`](app/site360-content.ts)
içindedir.

Yönlendirme: `app/page.tsx` ve `app/[...slug]/page.tsx` sunucu bileşenidir,
önce `requireTenantSession` ile oturumu doğrular, sonra o kiracının tahakkuk
anlık görüntüsünü okuyup aynı SPA'ya `initialPath` ile verir. `/giris` ve
`/admin` statik segment oldukları için catch-all rotanın önüne geçer.

### Kimlik ve kiracı sınırı

| Katman | Dosya | Kural |
|---|---|---|
| Parola | `lib/auth/password.ts` | WebCrypto PBKDF2-SHA256. Workers'ta bcrypt yok. |
| Oturum | `lib/auth/session.ts` | Çerezde ham jeton, D1'de yalnız SHA-256 özeti. |
| Sunucu bileşeni kapısı | `lib/auth/guard.ts` | `requireTenantSession` / `requirePlatformSession` |
| Rota kapısı | `lib/accrual/http.ts` | `withTenant` / `withPlatform` / `withSession` |
| Daraltma | `lib/tenant/scope.ts` | `owned()` = kendi satırı · `shared()` = kendi + platform |
| Platform metrikleri | `lib/platform/metrics.ts` | **Tek kiracılar-arası okuma.** Yalnız platform kapısından. |

### Tahakkuk motoru — katmanlar

| Katman | Dosya | Kural |
|---|---|---|
| Saf çekirdek | `lib/accrual/engine.ts` | Veritabanı, ağ, global saat **yok**. Her şey argümandan gelir. |
| Dönem/saat | `lib/period.ts` | Tüm zaman aritmetiği Europe/Istanbul'dan. Sunucunun yerel saati asla kullanılmaz. |
| Kalıcılık | `lib/accrual/service.ts` | D1 okuma/yazma, atomik çalıştırma, geri alma, telafi, seed. |
| Doğrulama | `lib/accrual/dto.ts` | Tarayıcıdan gelen hiçbir alan güvenilir değildir. |
| Sunum verisi | `lib/accrual/snapshot.ts` | Sunucudan istemciye giden tek paket. |
| Ekran eşlemesi | `app/live-screens.ts` | Canlı veriyi mevcut `TableConfig`/`ReportConfig` şekline çevirir. |

Yeni mantık yazarken: **hesaplama `engine.ts`'e, yan etki `service.ts`'e**
gider. Motor saf kaldığı sürece `tests/accrual-engine.test.mjs` ile
veritabanısız test edilebilir.

## Bozmaman gereken değişmezler

0. **Kiracı kimliği daima oturumdan gelir.** İstek gövdesinden, sorgu
   dizesinden veya çerezden `siteId` okuma. Kiracıya ait her sorgu
   `owned()`/`shared()` ile daraltılır; daraltmasız tek sorgu bir sitenin
   finansal verisini diğerine sızdırır. `tests/tenant-isolation.test.mjs`
   `service.ts`'i tarayıp daraltmasız sorgu kalmadığını doğrular — yeni bir
   kiracı tablosu eklediğinde `TENANT_TABLES` listesini güncelle.

1. **Mükerrer tahakkuk imkânsız olmalı.** `automation_period_locks` tablosunda
   `(rule_id, period)` benzersizdir ve kilit satırı, fişlerle **aynı
   `db.batch()`** içinde yazılır. Eşzamanlı ikinci çağrı UNIQUE ihlaliyle tüm
   batch'i geri alır. Bunu "önce sorgula sonra yaz" ile değiştirme — yarış açar.

2. **Tüm PK'lar uygulama tarafında üretilen UUID metinleridir.** D1 batch'inde
   `RETURNING id` sonucunu bir sonraki ifadeye taşıyamazsın; atomiklik buna
   bağlı. `autoIncrement` ekleme.

3. **Dönem anahtarı Europe/Istanbul'dan hesaplanır.** `periodOf(date)` kullan,
   `date.getMonth()` kullanma. Workers UTC çalışır; 31 Ağustos 21:30 UTC =
   1 Eylül Istanbul'dur.

4. **Geri alma fiş silmez.** `reversed` işaretler, kilidi düşürür. Denetim izi
   korunur; finans ekranları `reversed` kayıtları zaten dışlar.

5. **Oran kurala kopyalanmaz.** Kural `index_id` tutar, tutarı her seferinde
   `index_rates`'ten hesaplar. Oranı kurala yazmak "tek yerden güncelleme"
   özelliğini yok eder.

6. **Oran değişikliği geriye dönük değildir.** Yazılmış fişler değişmez; ekran
   hangi dönemlerin bayat kaldığını söyler. Sessizce geçmişi yeniden yazma.

7. **Dış tetikleyici fail-closed.** `TAHAKKUK_TRIGGER_SECRET` tanımlı değilse
   `/api/tahakkuk/run` 503 döner. Anahtarı sorgu dizesinden okuma — sorgu
   dizeleri erişim günlüklerine düşer.

8. **D1 yoksa ekran çökmez.** `buildSnapshot` hatayı yakalar ve
   `emptySnapshot(reason)` döner; ekranlar demo veriye düşer, tahakkuk ekranları
   sebebi yazan uyarı gösterir. Bu davranışı testler doğruluyor.

## Tuzaklar

- **D1 tek ifadede en fazla 100 bağlı parametre kabul eder.** Sınır satır
  değil PARAMETRE sayısıdır: 10 kolonlu bir tabloya 10 satırlık toplu INSERT
  zaten tavandır. Aşınca hata `too many SQL variables` gelir ve tüm
  `db.batch()` düşer — panel 200 döner ama bomboş açılır. Bir tabloya kolon
  eklemek, ilgisiz görünen bir toplu yazmayı bozabilir. Çok satırlı yazmalar
  ve uzun `IN (...)` listeleri `lib/d1.ts` içindeki `chunkForD1` ile
  parçalanır; hesap `tests/d1-limits.test.mjs` ile sabitlenmiştir.
- **Yeni seed edilen kiracıda telafi zorlanır.** Telafi kısıtlaması
  (`CATCH_UP_THROTTLE_MS`) kurallardan önce yazılmış olabilir; bu durumda yeni
  kiracının paneli kuralları olduğu hâlde 5 dakika boş görünür. `buildSnapshot`
  seed gerçekten çalıştıysa `ensureCatchUp`'a `force` geçer.
- **`ALTER TABLE` idempotent değildir.** `db/migrate.ts` `CREATE`/`DROP`
  ifadelerini `IF [NOT] EXISTS`'e çevirir ama `ALTER TABLE ADD COLUMN` bunu
  kabul etmez. Eşzamanlı iki istek aynı migration'ı başlatabildiği için "zaten
  yapılmış" anlamına gelen hatalar (`duplicate column name` vb.) yutulur;
  başka her hata yukarı fırlar.
- **SQLite `ADD COLUMN ... NOT NULL` default'suz kabul etmez.** drizzle-kit
  bunu üretir ve migration ilk satırda düşer. Elle DEFAULT verip ardından
  UPDATE ile geri doldurmak gerekir; TypeScript şeması default'suz kalır ki
  INSERT tipi `site_id` istemeye devam etsin. Örnek: `drizzle/0001_*.sql`.
- **`cloudflare:workers` statik import edilmez.** Node'da (testlerde) çözülemez
  ve tüm modül grafiğini çökertir. `db/index.ts` ve `lib/accrual/env.ts` bunu
  dinamik import ile tembel yükler. `getDb()` bu yüzden `async`'tir.
- **`lib/` içindeki içe aktarımlar `.ts` uzantılıdır** (`../period.ts`). Sebep:
  `node --test` motor testlerini doğrudan çalıştırabilsin. `tsconfig.json`
  içinde `allowImportingTsExtensions` bunun için açık.
- **Şema otomatik uygulanır.** `db/migrate.ts`, `drizzle/*.sql` dosyalarını
  derleme zamanında paketler ve uygulanmamışları çalıştırır (`_migrations`
  tablosuyla takip). Bu şablon `wrangler.jsonc` kullanmadığı için yerelde şemayı
  kuran başka mekanizma yoktur.
- **Cron trigger tanımlanamaz.** `.openai/hosting.json` yalnız
  `project_id`/`d1`/`r2` alır. Tam saatli çalışma dış tetikleyiciden gelir;
  telafi taraması ise her sayfa isteğinde eksik dönemi kapatır.
- **Gösterim tahsilatı uydurma veridir.** `ensureDemoCollections` geçmiş
  fişlerin bir kısmını ödenmiş işaretler; motor kendiliğinden ödeme üretmez.
  Gerçek tahsilat entegrasyonu yoktur.
- **`.simulation-pill` bir yerde gizlidir** (`.bank-hero` içinde, mobilde).
  Rozet görünmüyorsa önce CSS'e bak.

## Dış eylem kapısı

Bu depoda **`deploy` / `publish` komutlarını kendiliğinden çalıştırma.**
`.openai/hosting.json` içindeki `project_id` gerçek bir Sites projesini işaret
eder ve yayınlama geri alınamaz biçimde canlı siteyi değiştirir. Yayınlama
yalnızca kullanıcı o oturumda açıkça istediğinde yapılır.

Aynı şekilde `.dev.vars` dosyası gizli anahtar taşır, git tarafından yok
sayılır ve içeriği hiçbir çıktıya, log'a veya commit'e yazılmaz. İki anahtar
vardır ve ikisi de fail-closed'dır: `TAHAKKUK_TRIGGER_SECRET`
(`/api/tahakkuk/run`) ve `ADMIN_BOOTSTRAP_SECRET` (`/api/auth/kurulum`).
Kurulum ucu ayrıca ilk platform yöneticisi oluşturulduktan sonra kalıcı olarak
kapanır.

## Henüz yapılmamış — uydurma

- **Platform defteri yok.** Abonelik, bize kesilen fatura, POS komisyonu ve
  kar-zarar tabloları kurulmadı. `/admin` içindeki "Bizim alacağımız" kutusu
  bu yüzden bilerek `BAĞLI DEĞİL` durumundadır. Oraya rakam yazmadan önce
  `subscriptions` / `platform_invoices` / `pos_settlements` tablolarını kur.
- **Ekran HTML doğrulaması kayboldu.** Panel oturum istediği ve Node test
  ortamında D1 bulunmadığı için ~90 ekranın render testi yapılamıyor;
  `tests/rendered-html.test.mjs` artık oturum kapısını ve giriş ekranını
  doğruluyor. Gerçek ekran kapsamı için Miniflare destekli entegrasyon testi
  gerekir.
- **Giriş denemesi sınırlanmıyor.** Kaba kuvvet denemesine karşı hız sınırı
  yok; kullanıcı sayımı sızdırmayan tek tip hata mesajı ve sabit zamanlı
  parola karşılaştırması var, ama deneme sayacı yok.

## Ayrıntılı belge

Tahakkuk motorunun tam davranışı, API uçları, veri modeli ve kurulum adımları
[`README.md`](README.md) → "Periyodik Tahakkuk Motoru" bölümünde. Yeni
kurulum yapan için [`KURULUM.md`](KURULUM.md).
