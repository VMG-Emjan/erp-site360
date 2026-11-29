# vinext-starter

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and
Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` holds the periodic accrual schema (see "Periyodik Tahakkuk Motoru")
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

Signed-in visitors receive both `oai-authenticated-user-id` and `oai-authenticated-user-email`. Private Sites require every visitor to sign in; public Sites may also have anonymous visitors, for whom neither header is present.

The user ID is stable for the same user on the same Site and different across Sites. Email and name are intended for display or contact purposes.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const userId = requestHeaders.get("oai-authenticated-user-id");
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Periyodik Tahakkuk Motoru

Site360'ın aidat, demirbaş fonu ve sabit gider tahakkuklarını dönem dönem
otomatik üreten katman. Üç parçadan oluşur.

### 1. Artış Endeksi Tanımları

`/finans/tanimlar/artis-endeksi`

Oran kurala elle yazılmaz. `TUFE`, `SABIT-10` gibi bir endeks tanımı açılır ve
oranlar dönem dönem (`YYYY-MM`) o tanıma girilir. Bir kural endekse bağlandığında
tutarını her dönem buradan hesaplar; oran satırı düzeltildiğinde o endekse bağlı
**tüm** kurallar tek yerden güncellenir.

İki endeks türü vardır ve bu ayrım eksik veri uyarısını belirler:

| Tür | Anlamı | Eksik ay davranışı |
|---|---|---|
| `published` (yayımlanan) | TÜFE gibi her ay yayımlanan oran | Oranı girilmemiş ay **uyarı** üretir |
| `fixed` (sabit) | Sözleşmeye bağlı, dönemsel zam | Oransız ay kasıtlı %0 sayılır, uyarı yok |

**Oran nasıl uygulanır:** Baz tutar, kuralın başlangıç dönemindeki tutardır.
Başlangıçtan **sonraki** her oran satırı bileşik çarpılır:

```
tutar(dönem) = bazTutar × Π (1 + oran_i / 100)      // startPeriod < i ≤ dönem
```

Başlangıç dönemine yazılan oran uygulanmaz — baz tutar zaten o dönemin tutarıdır.

**Geriye dönük değil:** Oran değişikliği gelecek tahakkukları ve yeniden
çalıştırılan dönemleri etkiler; zaten yazılmış fişler olduğu gibi kalır. Oran
kaydedildiğinde ekran, hangi kuralların yeni tutarını ve kaç dönemin "eski
oranla yazıldığını" (bayat) listeler. Düzeltmek için o çalıştırma geri alınıp
dönem yeniden çalıştırılır.

### 2. Otomatik İşlem Kuralları

`/finans/gider/otomatiklestirme`

Gerçek CRUD + 4 adımlı sihirbaz + önizleme + çalıştırma geçmişi + geri alma.

Sihirbaz adımları: **Temel bilgiler** (ad, yön, tür) → **Hedef kitle** (tüm
meskenler / blok / aidat grubu / tek mesken / cari hesap, arsa payı çarpanı) →
**Tutar ve artış** (baz tutar, artış kaynağı, yuvarlama) → **Zamanlama ve
önizleme** (sıklık, ayın günü, başlangıç/bitiş dönemi, açıklama şablonu).

**Önizleme hiçbir şey yazmaz.** `POST /api/tahakkuk/onizleme` kaydedilmemiş bir
taslağı da kayıtlı bir kuralı da hesaplar; bekleyen her dönem için uygulanan
artış, birim tutar, kayıt sayısı ve toplam gösterilir.

**Geri alma fiş silmez.** Çalıştırmanın ürettiği fişler `reversed` işaretlenir
(denetim izi kalır), dönem kilidi düşer ve dönem düzeltilmiş oranla yeniden
çalıştırılabilir hale gelir. Gerekçe zorunludur.

**Silme koruması.** Çalıştırma geçmişi olan kural doğrudan silinmez; ekran
onay ister, onaylanırsa geçmişiyle birlikte silinir ve fişleri geri alınır.
Bağlı kuralı olan endeks hiç silinmez (sessizce silmek o kuralların artışını
fark ettirmeden %0'a düşürürdü).

Açıklama şablonu alanları: `{donem}` `{kural}` `{blok}` `{kapi}` `{sakin}` `{tutar}`

### 3. Zamanlayıcı

Tahakkuk anı: **her dönemin belirlenen günü saat 03:00, Europe/Istanbul.**
Zaman aritmetiğinin tamamı IANA saat diliminden hesaplanır; sunucunun yerel
saati hiçbir yerde kullanılmaz (Workers UTC çalışır).

Bu barındırma katmanında **Cloudflare Cron Trigger tanımlanamaz** —
`.openai/hosting.json` yalnız `project_id`/`d1`/`r2` alır ve şablon
`wrangler.jsonc` kullanmaz. Bu yüzden zamanlama iki katmanlıdır:

1. **Telafi taraması (her sayfa isteğinde).** Tahakkuk anı geçmiş ama
   yazılmamış her dönem sırayla kapatılır. Sunucu aylarca kapalı kalsa bile
   hiçbir dönem atlanmaz. D1'i yormamak için 5 dakikada birden sık taranmaz.
2. **Dış tetikleyici (tam saat).** `POST /api/tahakkuk/run`, paylaşılan gizli
   anahtarla çağrılır. Önerilen cron: `0 3 1 * *` (Europe/Istanbul).

İkisi de aynı idempotent motoru çağırır, bu yüzden kaç kez tetiklendiği önemsiz.

**Mükerrer tahakkuk neden imkânsız:** her dönem için `automation_period_locks`
tablosuna `(rule_id, period)` benzersiz kilidi, fişlerle **aynı atomik
`db.batch()` içinde** yazılır. Eşzamanlı ikinci bir tetikleyici UNIQUE ihlaliyle
batch'in tamamını geri alır. "Önce kontrol et sonra yaz" yarışı yoktur.

#### Dış tetikleyiciyi açma

Gizli anahtar tanımlı değilse uç **çalışmaz** (503 döner) — güvenli taraf kapalıdır.

```bash
# Yerel geliştirme: .dev.vars.example dosyasını kopyalayın
cp .dev.vars.example .dev.vars
# içine uzun rastgele bir değer yazın:
# TAHAKKUK_TRIGGER_SECRET=...
```

Üretimde bu değer platformun gizli değişken deposuna girilir, repoya yazılmaz.
`.dev.vars` git tarafından yok sayılır.

Çağrı (gizli anahtar yalnız başlıkta taşınır; sorgu dizesi erişim günlüklerine düşer):

```bash
curl -X POST https://<site>/api/tahakkuk/run \
  -H "x-tahakkuk-secret: $TAHAKKUK_TRIGGER_SECRET"

# Yalnız GET atabilen zamanlayıcılar için:
curl https://<site>/api/tahakkuk/run \
  -H "authorization: Bearer $TAHAKKUK_TRIGGER_SECRET"
```

### Veri modeli

| Tablo | İşlevi |
|---|---|
| `index_definitions` / `index_rates` | Artış endeksi tanımı ve dönem oranları |
| `automation_rules` | Kural tarifi (hedef, baz tutar, oran kaynağı, sıklık) |
| `automation_period_locks` | `(rule_id, period)` benzersiz — idempotency'nin tek kaynağı |
| `automation_runs` | Çalıştırma geçmişi (tetikleyici, uygulanan oran, geri alma) |
| `ledger_entries` | Üretilen tahakkuk fişleri — finans ekranları buradan okur |
| `units` | Tahakkukun hedeflediği bağımsız bölümler |
| `system_state` | Son telafi taraması, seed sürümü |

Tüm birincil anahtarlar uygulama tarafında üretilen UUID metinleridir. Sebep:
D1'de çok ifadeli atomiklik yalnız `db.batch()` ile sağlanır ve batch içinde
`RETURNING id` sonucunu bir sonraki ifadeye taşımak mümkün değildir.

### Canlı veriye bağlanan ekranlar

Aşağıdaki ekranlar artık D1'den okur ve **CANLI VERİ** rozeti taşır; listede
olmayan ekranlar demo verisiyle çalışmaya devam eder ve **DEMO VERİ** gösterir.
Liste tek yerde tanımlıdır: `app/live-screens.ts`.

- Anasayfa kartları
- Kişi (Site Sakini), Bağımsız Gelir Listesi, Tüm Gider Listesi, Ödenmemiş
  Giderler, Detaylı Cari Paneli, Gelir Türü, Gider Türü, İcra Takibi
- Raporlar: Detaylı Borç Listesi, Gelir Bakiyeleri, Dönemsel Borçlar, Vadesini
  Geçirenler, Gider Dağılımı, Mesken Finansal Durumu, Cari Borçlar, Gelir Gider
  Tablosu, Kar-Zarar Endeksi

D1 bağlı değilse ekranlar çökmez: tahakkuk ekranları sebebi yazan bir uyarı
paneli, diğerleri demo veriyi gösterir.

### Yerel geliştirme

```bash
npm run dev
```

İlk istekte şu üç adım otomatik çalışır ve hepsi idempotenttir:

1. **Şema** — `drizzle/*.sql` uygulanır (`db/migrate.ts`). Bu şablon
   `wrangler.jsonc` kullanmadığı için Miniflare D1'i boş açılır; şemayı kuran
   başka bir mekanizma yok. Uygulanan dosyalar `_migrations` tablosunda tutulur.
2. **Seed** — 10 mesken, 2 endeks (TÜFE + SABIT-10), 3 kural.
3. **Telafi** — kuralların başlangıcından bugüne kadarki tüm dönemler yazılır.

Ayrıca bir kerelik **gösterim tahsilatı** uygulanır: son iki dönem açık kalır,
daha eski fişler sabit bir borçlu kümesi (C Blok ve 2/4 numaralı kapılar)
dışında ödenmiş işaretlenir. Motor kendiliğinden ödeme üretmez; bu adım yalnız
finans ekranlarının %0 tahsilat göstermemesi içindir.

Sıfırdan başlamak için yerel D1 durumunu silin:

```bash
rm -rf .wrangler/state/v3/d1
```

Şema değiştirdiyseniz migration üretin:

```bash
npm run db:generate
```

### API uçları

| Uç | İşlev |
|---|---|
| `GET /api/tahakkuk/ozet` | Tüm durum (ekranların okuduğu anlık görüntü) |
| `GET/POST /api/tahakkuk/endeksler` | Endeks listesi / yeni endeks |
| `PATCH/DELETE /api/tahakkuk/endeksler/:id` | Endeks güncelle / sil |
| `POST/DELETE /api/tahakkuk/endeksler/:id/oranlar` | Dönem oranı upsert / sil (+ etki raporu) |
| `GET/POST /api/tahakkuk/kurallar` | Kural listesi / yeni kural |
| `PATCH/DELETE /api/tahakkuk/kurallar/:id` | Kural güncelle / sil (`?force=1` geçmişiyle) |
| `POST /api/tahakkuk/onizleme` | Kuru çalıştırma — hiçbir şey yazmaz |
| `POST /api/tahakkuk/calistir` | Elle çalıştır (`ruleId` yoksa bekleyen tümü) |
| `POST /api/tahakkuk/geri-al` | Çalıştırmayı geri al (gerekçe zorunlu) |
| `POST/GET /api/tahakkuk/run` | Dış zamanlayıcı — gizli anahtar zorunlu |
| `POST /api/tahakkuk/tahsilat` | Açık fişleri tahsil edilmiş işaretle |

### Testler

```bash
npm test    # build + 28 test
```

`tests/accrual-engine.test.mjs` motorun saf çekirdeğini veritabanısız doğrular:
saat dilimi sınırları, dönem aritmetiği, sıklık hizalaması, telafi listesi,
idempotency, bileşik oran, yuvarlama, hedef seçimi, açıklama şablonu.
`tests/rendered-html.test.mjs` sunucu render'ını ve D1 yokken demo veriye
düşüşü doğrular.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the starter and run the engine + rendered-HTML tests
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
