# Site360 — Devir Notu

**Tarih:** 2026-09-05
**Konu:** Tek kiracılı demo panelin çok kiracılı (multi-tenant) SaaS'a çevrilmesi + platform yönetim paneli
**Durum:** Kapı 0, 1, 2 tamam ve canlı doğrulandı. Kapı 3 (platform defteri) yapılmadı.

Bu belge, projeyi devralan kişi veya araç içindir. Neyin neden yapıldığını, hangi kuralların bozulmaması gerektiğini ve neyin **bilerek eksik bırakıldığını** anlatır.

---

## 1. Talep neydi

Müşteriden gelen istek:

> "Bir de kendimize admin paneli yapmamız gerekiyor. Kaç kayıtlı müşteri (bina, site) var, borç alacak takibi gibi. Örnek POS'a yatan, POS'tan kesilecek komisyon, kar zarar gibi durumlar ve fatura takibi gibi gösteren bir ekran yapıldı mı satışa hazır oluyor."

Sahibin stratejisi:

> "Site360 paneline bağlanmadan login paneline bağlanırız. Her kullanıcının kendi login aşaması olur, bizim login olduğumuz yer admin panelini açar. Tek sistem üstüne inşa etmiş oluruz."

**Strateji onaylandı.** Ama şu tespit yapıldı: strateji doğru, fakat asıl iş login değil **multi-tenancy**. Login yarım günlük iş; veritabanında kiracı kavramının hiç olmaması ise mimari bir boşluktu.

### Devralma anındaki kanıtlar

| Bulgu | Kanıt |
|---|---|
| Kimlik doğrulama sıfırdı | `app/chatgpt-auth.ts` dosyası vardı ama **hiçbir yerden çağrılmıyordu** (0 referans). Panel tamamen açıktı. |
| Şemada kiracı kavramı yoktu | `units.site_name` kolonu vardı ama hiçbir kod okumuyordu — ölü kolon. Diğer 7 tabloda site kimliği hiç yoktu. |
| Veritabanı tek siteliktı | `units_block_door_unique` indeksi **global** `(block, door_no)` üzerindeydi. İki farklı site aynı anda "A Blok / 1" giremezdi. |

---

## 2. Onaylanan üç karar

Bunlar sahibine soruldu ve onaylandı. Değiştirmeden önce ona danış.

### 2.1 Login = e-posta + parola

ChatGPT SSO altyapısı hazırdı (`chatgpt-auth.ts`) ama **kullanılmadı**. Sebep: her apartman yöneticisinden ChatGPT hesabı açmasını istemek gerçekçi değil. Satılabilir ürün kendi oturum sistemini taşımalı.

Sonuç: Workers'ta bcrypt/argon2 yok (native modül yüklenemez), bu yüzden **WebCrypto PBKDF2-SHA256** kullanıldı.

### 2.2 Admin panelinde borç-alacak = İKİ AYRI KUTU

Bu kural önemlidir ve kolayca bozulur. **İki farklı defter vardır ve asla tek toplamda birleşmezler:**

| Defter | İçerik | Durum |
|---|---|---|
| **Müşterinin defteri** | Sakinlerin aidat borcu, site giderleri, tahsilat | ✅ Çalışıyor (`ledger_entries`) |
| **Bizim defterimiz** | Abonelik ücreti, tenant'a kestiğimiz fatura, POS komisyonu, kar-zarar | ❌ **Kurulmadı** |

Bunlar farklı paralardır. Toplanırsa hiçbir şey ifade etmeyen bir rakam çıkar. `/admin` ekranında üstte "Bizim alacağımız", altta "Müşterilerin tahsilat sağlığı" olarak ayrı dururlar.

### 2.3 POS komisyonu = settlement dosyası import

Gerçek iyzico API entegrasyonu değil. Sebep: üye işyeri hesabı + API anahtarı + doğrulama süreci gerekir, anahtar gelene kadar ekran boş kalır. Settlement dosyası (CSV/XLS) import etmek $0 maliyetli ve bugün çalışır. Gerçek API sonraki faz.

**Henüz ikisi de yapılmadı** (Kapı 3).

---

## 3. Mimari — nasıl çalışıyor

### 3.1 Tek kapı, rol yönlendirmesi

```
                        /giris   (tek login ekranı)
                            |
                    rol ve site_id
                 ┌──────────┴──────────┐
           tenant_user            platform_admin
        (site_id = kiracı id)   (site_id = "_platform")
                 |                      |
                 ▼                      ▼
          /  (Site360 paneli)       /admin
      yalnız kendi sitesinin      tüm kiracıların
      verisi — zorunlu scope      özet sayıları
```

| Rol | `site_id` | Görebildiği |
|---|---|---|
| `platform_admin` | `_platform` | `/admin` — müşteri sayısı, büyüklük, tahsilat sağlığı |
| `tenant_admin` | kiracının UUID'si | `/` — yalnız kendi sitesi |
| `tenant_user` | kiracının UUID'si | `/` — yalnız kendi sitesi |

`/giris` ve `/admin` **statik segment** oldukları için `app/[...slug]` catch-all rotasının önüne geçerler.

### 3.2 Kiracı sınırı — en kritik konu

**D1'de satır düzeyi güvenlik (RLS) yoktur.** İzolasyon tamamen sorguya eklenen `site_id` koşuluna bağlıdır. Bir `WHERE` unutulursa bir sitenin finansal verisi başka bir siteye sızar ve bu **sessizce** olur.

Bu yüzden:

1. Kiracıya ait **her tabloda** `site_id TEXT NOT NULL` vardır. İstisna yoktur.
2. NULL kullanılmaz; platforma ait satırlar `"_platform"` sentinel değerini taşır. Sebep: SQLite'ta NULL'lar benzersizlik kontrolünde ayrı sayılır, bu da "tek bir global TÜFE" gibi kısıtları sessizce delerdi.
3. Daraltma elle yazılmaz, `lib/tenant/scope.ts` üzerinden geçer:
   - `owned(column, siteId)` → yalnız kendi satırı
   - `shared(column, siteId)` → kendi satırı + platform satırları (paylaşılan referans veri)
4. Kural bir testle zorlanır: `tests/tenant-isolation.test.mjs` `service.ts` kaynağını tarar, daraltmasız kiracı sorgusu bırakılmadığını doğrular.

### 3.3 Paylaşılan referans veri — TÜFE

TÜFE her kiracıda aynıdır. Kiracı başına kopyalansaydı, bir oran düzeltmesi için N kiracıyı tek tek güncellemek gerekirdi.

Çözüm: TÜFE `site_id = "_platform"` satırıdır, tüm kiracılara `shared()` üzerinden **okunur** görünür ama **yazılamaz** (403). Kiracı kendi sözleşmesine bağlı sabit endeksini (`SABIT-10`) kendi `site_id`'siyle tanımlar.

### 3.4 Katman haritası

| Katman | Dosya | Sorumluluk |
|---|---|---|
| Saf motor | `lib/accrual/engine.ts` | Veritabanı/ağ/saat **yok**, her şey argümandan gelir |
| Dönem/saat | `lib/period.ts` | Tüm zaman aritmetiği Europe/Istanbul |
| Kalıcılık | `lib/accrual/service.ts` | D1 okuma/yazma, atomik çalıştırma, geri alma, seed |
| Doğrulama | `lib/accrual/dto.ts` | Tarayıcıdan gelen hiçbir alan güvenilir değil |
| Sunum verisi | `lib/accrual/snapshot.ts` | Sunucudan istemciye giden tek paket |
| Ekran eşlemesi | `app/live-screens.ts` | Canlı veriyi mevcut TableConfig/ReportConfig şekline çevirir |
| **Parola** | `lib/auth/password.ts` | PBKDF2-SHA256, sabit zamanlı karşılaştırma |
| **Oturum** | `lib/auth/session.ts` | Çerezde ham jeton, D1'de SHA-256 özeti |
| **Sunucu bileşeni kapısı** | `lib/auth/guard.ts` | `requireTenantSession` / `requirePlatformSession` |
| **Rota kapısı** | `lib/accrual/http.ts` | `withTenant` / `withPlatform` / `withSession` |
| **Daraltma** | `lib/tenant/scope.ts` | `owned()` / `shared()` |
| **Platform metrikleri** | `lib/platform/metrics.ts` | ⚠️ Tek kiracılar-arası okuma |
| **D1 sınırı** | `lib/d1.ts` | `chunkForD1` — 100 parametre tavanı |

---

## 4. Bozulmaması gereken değişmezler

`CLAUDE.md` içinde tam listesi var. Kritik olanlar:

### 0. Kiracı kimliği DAİMA oturumdan gelir

İstek gövdesinden, sorgu dizesinden veya çerezden `siteId` **okuma**. Okunsaydı, herhangi bir oturum sahibi `siteId` göndererek başka bir sitenin verisini okuyabilirdi. Test bunu zorlar.

### 1. Mükerrer tahakkuk imkânsız olmalı

`automation_period_locks` tablosunda `(rule_id, period)` benzersizdir ve kilit satırı, fişlerle **aynı `db.batch()`** içinde yazılır. Eşzamanlı ikinci çağrı UNIQUE ihlaliyle tüm batch'i geri alır.

**Not:** `site_id` bu benzersizliğe **eklenmedi**. `rule_id` zaten tek bir kiracıya ait global benzersiz UUID'dir, yani kiracı bilgisi kısıtta örtüktür. Kolon yalnız kiracı bazlı okuma/silme için var. Bunu değiştirme.

### 2. Tüm PK'lar uygulama tarafında üretilen UUID metinleridir

D1 batch'inde `RETURNING id` sonucunu bir sonraki ifadeye taşıyamazsın; atomiklik buna bağlı.

### 3. Dönem anahtarı Europe/Istanbul'dan hesaplanır

`periodOf(date)` kullan, `date.getMonth()` kullanma. Workers UTC çalışır; 31 Ağustos 21:30 UTC = 1 Eylül Istanbul'dur.

### 4. Geri alma fiş silmez

`reversed` işaretler, kilidi düşürür. Denetim izi korunur.

### 5. Oran kurala kopyalanmaz

Kural `index_id` tutar, tutarı her seferinde `index_rates`'ten hesaplar.

### 6. Dış tetikleyici fail-closed

`TAHAKKUK_TRIGGER_SECRET` tanımlı değilse `/api/tahakkuk/run` 503 döner. Anahtarı sorgu dizesinden okuma — sorgu dizeleri erişim günlüklerine düşer.

---

## 5. Tuzaklar — yol boyunca patlayan üç şey

Bunlar teorik değil; üçü de gerçekten oldu ve düzeltildi.

### 5.1 SQLite `ADD COLUMN ... NOT NULL` (default'suz) HER ZAMAN reddedilir

Tablo boş olsa bile. `drizzle-kit generate` tam olarak bunu üretir, yani migration ilk satırda düşerdi.

**Çözüm:** `drizzle/0001_stormy_maximus.sql` elle düzeltildi — kolonlar SQL düzeyinde `DEFAULT ''` ile eklenip ardından `UPDATE` ile eski kiracıya (`tnt_legacy_demo`) doldurulur. TypeScript şeması kasten default'suz bırakıldı ki INSERT tipi `site_id` istemeye devam etsin ve kiracısız yazma **derlemede** yakalansın.

Aynı migration'da drizzle'ın ürettiği ikinci hata: `system_state` tablosunu yeniden kurarken henüz var olmayan `site_id` kolonunu `SELECT` etmeye çalışıyordu. Sabit `'tnt_legacy_demo'` ile değiştirildi.

> **Kural:** drizzle-kit'in ürettiği migration'ı uygulamadan ÖNCE oku.

### 5.2 D1 tek ifadede en fazla 100 bağlı parametre kabul eder

Sınır satır değil **parametre** sayısıdır: satır × kolon. 10 kolonlu bir tabloya 10 satırlık toplu INSERT **zaten tavandır**.

`units` tablosuna `site_id` eklemek seed insert'ini 90'dan 100'e çıkardı → `too many SQL variables: SQLITE_ERROR` → tüm `db.batch()` düştü.

**Belirti sessizdi:** yeni kiracının paneli HTTP 200 dönüyor ama bomboş açılıyordu. Hata ancak `snapshot.reason` alanına bakınca göründü.

**Çözüm:** `lib/d1.ts` → `chunkForD1(rows, columns)`. Uzun `IN (...)` listeleri de aynı bütçeyi harcar (200 id = 200 parametre), o da parçalandı. Hesap `tests/d1-limits.test.mjs` ile sabitlendi.

> **Kural:** Bir tabloya kolon eklemek, ilgisiz görünen bir toplu yazmayı bozabilir.

### 5.3 Yeni seed edilen kiracı telafi kısıtlamasına takılıyordu

`ensureCatchUp` D1'i her istekte yormamak için 5 dakika boyunca tekrar taramaz. Ama telafi zaman damgası **kurallardan önce** yazılmış olabiliyordu; o durumda yeni kiracının paneli kuralları olduğu hâlde 5 dakika boş görünüyordu.

**Çözüm:** `buildSnapshot`, seed gerçekten çalıştıysa `ensureCatchUp`'a `force: true` geçer.

### 5.4 (Devam eden) `ALTER TABLE` idempotent değildir

`db/migrate.ts` `CREATE`/`DROP` ifadelerini `IF [NOT] EXISTS`'e çevirir ama `ALTER TABLE ADD COLUMN` bunu kabul etmez. Eşzamanlı iki istek aynı migration'ı başlatabildiği için "zaten yapılmış" anlamına gelen hatalar (`duplicate column name`, `already exists`, `no such index`) yutulur; **başka her hata yukarı fırlar**.

---

## 6. Eklenen ve değiştirilen dosyalar

Hepsi `7d0c763` commit'i içinde.

### Yeni — kimlik ve kiracı

```
lib/auth/password.ts          PBKDF2-SHA256 hash/verify, parola kuralı
lib/auth/session.ts           oturum oluştur/oku/sil, çerez, jeton özeti
lib/auth/guard.ts             sunucu bileşeni kapıları (redirect'li)
lib/tenant/scope.ts           owned() / shared() / requireSiteId()
lib/tenant/context.ts         oturumu ekran bilgisine çevirir (kiracı adı)
lib/platform/metrics.ts       ⚠️ kiracılar-arası okuma — yalnız platform kapısından
lib/d1.ts                     chunkForD1 — 100 parametre tavanı
```

### Yeni — ekranlar ve uçlar

```
app/giris/page.tsx            giriş ekranı (oturumluysa yönlendirir)
app/giris/LoginForm.tsx       istemci formu
app/admin/page.tsx            platform paneli (requirePlatformSession)
app/admin/AdminPanel.tsx      istemci paneli — iki ayrı defter kutusu
app/api/auth/giris/route.ts   giriş, çerez yazar
app/api/auth/cikis/route.ts   çıkış, oturum satırını siler
app/api/auth/kurulum/route.ts ilk platform yöneticisi (3 kapılı)
app/api/admin/kiracilar/route.ts  kiracı listesi + yeni müşteri oluştur
```

### Yeni — testler

```
tests/tenant-isolation.test.mjs   kiracı sınırı kaynak denetimi
tests/d1-limits.test.mjs          100 parametre tavanı
```

### Değişen

```
db/schema.ts                  +site_id her tabloda, +tenants/users/sessions
drizzle/0001_stormy_maximus.sql   migration (elle düzeltildi)
db/migrate.ts                 ALTER TABLE dayanıklılığı
lib/accrual/service.ts        her fonksiyona siteId, chunkForD1, ensurePlatformIndexes
lib/accrual/snapshot.ts       buildSnapshot(siteId, options)
lib/accrual/http.ts           +withSession/withTenant/withPlatform
app/api/tahakkuk/*            hepsi withTenant'a geçti
app/page.tsx, app/[...slug]/page.tsx   requireTenantSession
app/Site360App.tsx            gerçek profil kartı + gerçek çıkış düğmesi
app/globals.css               giriş ekranı + admin paneli stilleri
tests/rendered-html.test.mjs  oturum kapısı testlerine dönüştürüldü
CLAUDE.md, KURULUM.md         güncellendi
```

---

## 7. Doğrulama — nasıl kanıtlandı

Testler değil, **çalışan sunucuda gerçek HTTP istekleriyle** doğrulandı. Yerel Miniflare D1, 3 kiracı.

| Deneme | Beklenen | Sonuç |
|---|---|---|
| Oturumsuz `GET /` | Giriş ekranına yönlen | ✅ 307 → `/giris?devam=/` |
| Yönlendirme gövdesi | Kiracı verisi sızmasın | ✅ boş |
| A'nın fiş kimliği **B** oturumuyla tahsil | Etkilemesin | ✅ `updated: 0` (A ile `updated: 1`) |
| A'nın kuralını B çalıştır | Reddet | ✅ "Kural bulunamadı" |
| A'nın kuralını B güncelle (PATCH) | Reddet | ✅ "Kural bulunamadı" |
| A'nın kuralını B sil (DELETE) | Reddet | ✅ "Kural bulunamadı" |
| A'nın çalıştırmasını B geri al | Reddet | ✅ "Çalıştırma bulunamadı" |
| Kiracı → `GET /admin` | Kendi paneline dön | ✅ 307 → `/` |
| Kiracı → `GET /api/admin/kiracilar` | Reddet | ✅ 403 |
| Platform → kiracı yazma ucu | Reddet | ✅ 403 |
| Oturumsuz API | Reddet | ✅ 401 "Oturum gerekli" |
| Yanlış parola vs. olmayan kullanıcı | **Aynı** mesaj | ✅ ikisi de "E-posta veya parola hatalı" |
| Kiracı TÜFE oranını değiştir | Reddet | ✅ 403 |
| A ve B TÜFE'yi görüyor mu | Evet (paylaşılan) | ✅ ikisinde de `TUFE` + `SABIT-10` |
| Yanlış anahtarla kurulum | Reddet | ✅ 401 |
| İkinci kurulum denemesi | Kalıcı kapan | ✅ 409 |
| Çıkış sonrası eski çerez | Geçersiz | ✅ 307 → `/giris` |

Admin paneli özeti (doğrulama sonundaki gerçek çıktı):

```
kiraci=3  blok=9  bolum=30  kullanici=2
toplam alacak=687.420  tahsilat%=38,9
 - Esma Caddesi Sitesi  | kullanici 0 | blok 3 | bolum 10 | alacak 220.580 | %36,4
 - Esma Caddesi Sitesi  | kullanici 1 | blok 3 | bolum 10 | alacak 231.310 | %40,5
 - Papatya Konaklari    | kullanici 1 | blok 3 | bolum 10 | alacak 235.530 | %39,4
```

Her kiracının rakamı ayrı — izolasyon çalışıyor.

**Otomatik testler:** 47/47 geçiyor. Lint temiz. `npx tsc --noEmit` temiz (kalan 2 uyarı `worker/index.ts` içindeki `Fetcher` / `D1Database` — şablondan gelir, Workers global tipleri yüklü değil, **yeni hata değildir, düzeltme girişimi yapma**).

---

## 8. YAPILMAYANLAR — bunlara rakam uydurma

### 8.1 Platform defteri yok (Kapı 3)

`subscriptions`, `platform_invoices`, `pos_settlements` tabloları **kurulmadı**. `/admin` ekranındaki "Bizim alacağımız" kutusu bu yüzden bilerek `BAĞLI DEĞİL` etiketiyle **boştur**.

> Oraya rakam yazmadan önce tabloları kur. Müşterinin asıl istediği ekran budur, ama uydurma veriyle doldurulursa "yeşil ekran kanıt değildir" durumuna düşer.

### 8.2 Ekran HTML testi kapsamı kayboldu

Panel artık oturum ister, Node test ortamında D1 yoktur → geçerli oturum üretilemez → **~90 ekranın HTML çıktısı doğrulanamıyor**.

Eskiden `tests/rendered-html.test.mjs` ekran içeriğine bakıyordu. O iddialar sessizce silinmedi; yerine oturum kapısı ve giriş ekranı doğrulanıyor, kapsam kaybı dosyanın başında ve `KURULUM.md`'de yazılı.

Gerçek ekran kapsamı için **Miniflare destekli entegrasyon testi** gerekir. Açık iş.

### 8.3 Giriş denemesi sınırlanmıyor

Kaba kuvvete karşı hız sınırı / deneme sayacı yok. Var olanlar: kullanıcı sayımı sızdırmayan tek tip hata mesajı, sabit zamanlı parola karşılaştırması, kullanıcı yokken bile aynı süreyi harcayan doğrulama.

### 8.4 Ekranların çoğu hâlâ demo

Canlı ekranlar tek dosyada tanımlı: `app/live-screens.ts` → 8 tablo + 9 rapor. Kalan ~75 ekran demo veriyle çalışır ve rozetinde `DEMO VERİ` yazar.

> **Satış uyarısı:** Admin paneli gerçek olup altındaki tenant paneli demo kalırsa ilk müşteri ilk hafta fark eder. Gerçekçi konumlandırma: bir dikey uçtan uca gerçek (aidat tahakkuk → tahsilat → rapor — bu zaten canlı), kalanı yol haritası.

### 8.5 Artık kiracı kaydı

Migration'ın oluşturduğu `tnt_legacy_demo` kaydı (`/admin` listesinde ikinci "Esma Caddesi Sitesi") **kullanıcısı olmadığı için kimsenin giremediği** bir kayıttır. Ya bir yönetici açılmalı ya da kayıt silinmeli. Karar sahibinde.

---

## 9. Çalıştırma

```bash
npm install          # Node >= 22.13
npm run dev          # yerel geliştirme, Miniflare D1 simüle edilir
npm run build        # derleme doğrulaması
npm test             # build + 47 test
npm run lint
npm run db:generate  # şema değişince migration üret
```

### İlk kurulum (sıfır veritabanında)

1. `.dev.vars` içine `ADMIN_BOOTSTRAP_SECRET=<uzun-rastgele>` yaz.
2. Sunucu çalışırken bir kez çağır:

```bash
curl -X POST http://localhost:3000/api/auth/kurulum \
  -H "content-type: application/json" \
  -H "x-kurulum-secret: <uzun-rastgele>" \
  -d '{"email":"admin@site360.local","password":"EnAz10Karakter1","displayName":"Platform Yonetimi"}'
```

Bu uç üç kapıdan geçer: anahtar tanımsızsa **503**, yanlışsa **401**, platform yöneticisi zaten varsa **kalıcı 409**.

3. `/giris` → admin hesabı → `/admin` → **＋ Yeni müşteri** ile ilk siteyi ve yöneticisini oluştur.
4. O yöneticinin e-postasıyla gir → panel ilk açılışta o kiracıya kendi örnek verisini kurar (10 mesken, 3 kural, ~128 fiş).

### Mevcut yerel veritabanındaki test hesapları

`.wrangler` altında duruyor, repoya girmedi:

| Hesap | Parola | Panel |
|---|---|---|
| `admin@site360.local` | `Platform2026x` | `/admin` |
| `a@site360.local` | `SiteBirParola1` | Esma Caddesi Sitesi |
| `b@site360.local` | `SiteIkiParola1` | Papatya Konakları |

---

## 10. Gizli anahtarlar

`.dev.vars` git tarafından yok sayılır, içeriği hiçbir çıktıya/log'a/commit'e yazılmaz. İki anahtar var, ikisi de fail-closed:

| Anahtar | Koruduğu uç | Tanımsızsa |
|---|---|---|
| `TAHAKKUK_TRIGGER_SECRET` | `/api/tahakkuk/run` | 503 |
| `ADMIN_BOOTSTRAP_SECRET` | `/api/auth/kurulum` | 503 |

Üretimde bunlar platformun gizli değişken deposuna girilir.

---

## 11. Dış eylem kapısı

`.openai/hosting.json` içindeki `project_id` **gerçek bir Sites projesini** işaret eder ve yayınlama geri alınamaz biçimde canlı siteyi değiştirir.

> `deploy` / `publish` komutlarını kendiliğinden çalıştırma. Yalnızca sahibi o oturumda açıkça istediğinde yayınla.

---

## 12. Sıradaki iş — Kapı 3

Müşterinin asıl istediği ekran. Yapılacaklar:

1. **Tablolar:** `subscriptions` (tenant_id, plan, aylık ücret, başlangıç), `platform_invoices` (tenant_id, dönem, tutar, KDV, durum, tahsil tarihi), `pos_settlements` (tarih, brüt, komisyon, net, sağlayıcı, tenant_id).
2. **Import:** settlement dosyası (CSV/XLS) yükleme ucu → brüt / komisyon / net satırlara ayrılır.
3. **Ekran:** `/admin` üstündeki "Bizim alacağımız" kutusunu doldur — abonelik alacağı, gecikmiş ödeme, POS komisyonu, kar-zarar.
4. **Kapı 4 (sonra):** gerçek iyzico API entegrasyonu.

**Başlamadan önce:** sahibinden **gerçek settlement dosyasının formatını** iste. Kolon adları ve sağlayıcının ürettiği yapı bilinmeden import kodu yazmak tahmine dayanır.

---

## 13. Referans belgeler

| Dosya | İçerik |
|---|---|
| `CLAUDE.md` | Mimari, değişmezler, tuzaklar, dış eylem kapısı — **önce bunu oku** |
| `KURULUM.md` | Sıfırdan kurulum, denenecek akış, testler, kapsam boşluğu |
| `README.md` | Tahakkuk motorunun tam davranışı, API uçları, veri modeli |
