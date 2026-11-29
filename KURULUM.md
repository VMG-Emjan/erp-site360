# Site360 — Kurulum

Bu paket, Site360 yönetim panelinin **periyodik tahakkuk motoru** eklenmiş
sürümüdür. Aşağıdaki adımlar sıfırdan çalışır hale getirir.

Bu dosyayı Claude Code'a okutabilirsin: *"KURULUM.md dosyasını oku ve projeyi
çalışır hale getir"* demen yeterli. Depoda ayrıca `CLAUDE.md` var; Claude Code
onu otomatik okur ve mimariyi, bozulmaması gereken kuralları oradan öğrenir.

---

## 0. Gereksinim

- **Node.js 22.13 veya üstü** (`node -v` ile kontrol et)
- Başka bir şey yok. Docker yok, veritabanı sunucusu yok, hesap yok.

Veritabanı yerelde **otomatik simüle edilir** (Cloudflare Miniflare D1).
Şema ve örnek veri ilk açılışta kendiliğinden kurulur.

---

## 1. Kur ve çalıştır

```bash
npm install
npm run dev
```

Terminalde çıkan adresi aç (genelde `http://localhost:3000`, port doluysa 3001).

Panel **oturum ister**: adresi açtığında `/giris` ekranına yönlenirsin. İlk
kurulumda henüz hiç kullanıcı yoktur, aşağıdaki adımı yapman gerekir.

### 1a. İlk platform yöneticisini oluştur

`.dev.vars` dosyasına bir kurulum anahtarı yaz (dosya git'e girmez):

```
ADMIN_BOOTSTRAP_SECRET=kendi-uzun-rastgele-degerin
```

Sunucu çalışırken bir kez çağır:

```bash
curl -X POST http://localhost:3000/api/auth/kurulum \
  -H "content-type: application/json" \
  -H "x-kurulum-secret: kendi-uzun-rastgele-degerin" \
  -d '{"email":"admin@site360.local","password":"EnAz10Karakter1","displayName":"Platform Yonetimi"}'
```

Bu uç üç kapıdan geçer: anahtar tanımlı değilse **503**, anahtar yanlışsa
**401**, ve bir platform yöneticisi zaten varsa **kalıcı olarak 409** döner.
Yani anahtar sonradan sızsa bile ikinci bir yönetici açılamaz.

Artık `/giris` ekranından bu hesapla girip **`/admin`** paneline ulaşırsın.

### 1b. İlk müşteriyi (siteyi) oluştur

`/admin` → **＋ Yeni müşteri**. Site adı, şehir ve o sitenin ilk yöneticisinin
e-posta + geçici parolası girilir. Kiracı kaydı ile site yöneticisi birlikte
oluşturulur; yöneticisiz kiracı kimsenin giremediği ölü bir kayıt olurdu.

Sonra o yöneticinin e-postasıyla `/giris`'ten gir — Site360 paneli açılır.

**İlk panel açılışında otomatik olan üç şey** — hepsi tekrar çalıştırılabilir,
ikinci kez bir şey bozmaz:

1. **Şema kurulur** — `drizzle/*.sql` uygulanır.
2. **O kiracıya örnek veri yazılır** — 10 mesken, bir sabit endeks (SABIT-10),
   3 otomatik kural. TÜFE endeksi kiracıya kopyalanmaz: platform kapsamında
   tek satırdır ve tüm sitelere ortak görünür.
3. **Geçmiş dönemler kapatılır** — kuralların başlangıcından bugüne kadarki tüm
   tahakkuklar üretilir (yaklaşık 19 çalıştırma, 128 kayıt).

Beklenen sonuç: anasayfada gerçek rakamlar görünür (sabit demo değerleri değil).

---

### Windows'ta klasör yolu kısa olsun

Projeyi **kısa bir yola** aç: `C:\site360` veya `C:\Users\<ad>\Desktop\site360` gibi.

Windows'un 260 karakterlik yol sınırı yüzünden, proje derin bir klasördeyse
yerel veritabanı dosyası (`.wrangler/state/v3/d1/...`) oluşturulamaz. Belirtisi:
ekranlar açılır ama tahakkuk ekranı "D1 yerel veritabanı açılamadı" der ve
kayıt sayıları sıfır görünür. Çözüm: projeyi daha kısa bir klasöre taşıyıp
`npm run dev` komutunu yeniden çalıştırmak.

## 2. Nereye bakmalı

| Ekran | Yol | Ne görürsün |
|---|---|---|
| **Platform paneli** | `/admin` (yalnız platform yöneticisi) | Kayıtlı müşteri, bina/bölüm sayısı, sitelerin tahsilat sağlığı |
| **Otomatikleştirme** | Finans → Gider → Otomatikleştirme | Kural listesi, 4 adımlı sihirbaz, çalıştırma geçmişi, zamanlayıcı |
| **Artış Endeksi Tanımları** | Finans → Tanımlamalar → Artış Endeksi Tanımları | Endeksler ve dönem oranları |
| Anasayfa | `/` | Canlı tahakkuk/tahsilat kartları |
| Bağımsız Gelir Listesi | Finans → Gelir → Bağımsız Gelir Listesi | Motorun ürettiği fişler |
| Detaylı Borç Listesi | Raporlar → Detaylı Borç Listesi | Mesken bazlı bakiyeler |

**Rozete bak:** `CANLI VERİ` = veritabanından okuyor. `DEMO VERİ` = eski sunum
verisi, henüz bağlanmadı. Hangi ekranların canlı olduğu tek dosyada tanımlı:
`app/live-screens.ts`.

---

## 3. Denemesi gereken akış (2 dakika)

Sistemin ana fikri şu: **oran kurala yazılmaz, ayrı bir tanımdan okunur.**
Bunu şöyle görürsün:

1. **Finans → Tanımlamalar → Artış Endeksi Tanımları** aç, soldan `TUFE` seç.
2. Dönem oranları tablosunda `Ağustos 2026` satırının oranını değiştir
   (örneğin %2,2 yerine %9 yaz, "Oranı kaydet").
3. Altta **"Değişikliğin etkisi"** paneli çıkar: *Aylık aidat* kuralının yeni
   birikimli artışı ve yeni tutarı, ayrıca kaç dönemin eski oranla yazıldığı.
4. **Finans → Gider → Otomatikleştirme** aç: *Aylık aidat* satırında güncel
   tutar değişmiş olur.

Oran hiçbir kurala kopyalanmaz; tek satır değişince ona bağlı bütün kurallar
yeni tutarı üretir.

**Diğer denenecekler:**
- *Yeni kural* → 4 adımlı sihirbaz. Son adımda **Önizle**: hangi dönemlerin
  yazılacağını, uygulanan artışı ve toplam tutarı gösterir. **Önizleme hiçbir
  şey yazmaz.**
- *Çalıştırma geçmişi* sekmesi → bir satırda **Geri al**. Fişler silinmez,
  iptal edilir; dönem yeniden çalıştırılabilir hale gelir.
- *Zamanlayıcı* sekmesi → sıradaki tahakkuk anları ve tetikleme mekanizması.

---

## 4. Zamanlayıcı nasıl çalışıyor

Tahakkuk anı: **her dönemin belirlenen günü saat 03:00, Europe/Istanbul.**

Bu barındırma katmanında Cloudflare Cron Trigger tanımlanamıyor, bu yüzden iki
katman var:

1. **Telafi taraması** — her sayfa isteğinde, tahakkuk anı geçmiş ama yazılmamış
   dönemler sırayla kapatılır. Sunucu aylarca kapalı kalsa bile dönem atlanmaz.
2. **Dış tetikleyici** — tam saat garantisi için. Aşağıdaki uç bir cron
   servisinden çağrılır.

Aynı dönem iki kez yazılamaz: veritabanında `(kural, dönem)` benzersiz kilidi
fişlerle aynı atomik işlemde yazılır.

### Dış tetikleyiciyi açmak (isteğe bağlı)

Gizli anahtar tanımlı değilse uç **hiç çalışmaz** (503 döner). Bu kasıtlıdır.

```bash
cp .dev.vars.example .dev.vars
```

`.dev.vars` içine uzun, rastgele bir değer yaz:

```
TAHAKKUK_TRIGGER_SECRET=buraya-uzun-rastgele-bir-deger
```

`npm run dev`'i yeniden başlat, sonra:

```bash
curl -X POST http://localhost:3000/api/tahakkuk/run \
  -H "x-tahakkuk-secret: buraya-uzun-rastgele-bir-deger"
```

Önerilen cron ifadesi: `0 3 1 * *` (Europe/Istanbul).

> `.dev.vars` git tarafından yok sayılır. Anahtarı repoya, ekran görüntüsüne
> veya mesaja yazma. Üretimde bu değer platformun gizli değişken deposuna
> girilir.

---

## 5. Testler

```bash
npm test     # derleme + 47 test
npm run lint
```

Beklenen: 47/47 geçer, lint temiz.

- `tests/accrual-engine.test.mjs` — motorun saf çekirdeği, veritabanısız:
  saat dilimi sınırları, dönem aritmetiği, telafi listesi, mükerrer engelleme,
  bileşik oran, yuvarlama, hedef seçimi.
- `tests/tenant-isolation.test.mjs` — kiracı sınırı: her tabloda `site_id`,
  daraltmasız sorgu kalmamış olması, uçların oturumdan kapsam alması, oturum
  jetonunun ham saklanmaması.
- `tests/d1-limits.test.mjs` — D1'in 100 bağlı parametre tavanı ve toplu
  yazmaların parçalanması.
- `tests/rendered-html.test.mjs` — oturum kapısı (yetkisiz istek panele
  giremez) ve giriş ekranının render'ı.

**Kapsam boşluğu:** panel oturum istediği ve Node test ortamında D1 olmadığı
için ~90 ekranın HTML çıktısı artık doğrulanamıyor. Eskiden bu testler ekran
içeriğine bakıyordu; şimdi yerine oturum kapısı doğrulanıyor. Gerçek ekran
kapsamı için Miniflare destekli entegrasyon testi gerekir — açık iş.

`npx tsc --noEmit` çalıştırırsan `cloudflare:workers`, `Fetcher`, `D1Database`
için üç uyarı görürsün. Bunlar şablondan gelen eski uyarılardır, yeni hata
değildir.

---

## 6. Sıfırdan başlamak

Yerel veritabanını silip baştan kurmak için:

```bash
rm -rf .wrangler/state/v3/d1
npm run dev
```

Windows PowerShell'de:

```powershell
Remove-Item -Recurse -Force .wrangler\state\v3\d1
npm run dev
```

---

## Yayınlamadan önce okunması gereken

Bu pakette `.openai/hosting.json` içindeki `project_id` alanı **kasıtlı olarak
boş bırakılmıştır.**

Orijinal depoda bu alan yayında olan gerçek Site360 projesini işaret ediyor.
Paketi olduğu gibi alıp yayınlarsan canlı siteyi geri alınamaz biçimde
değiştirmiş olursun. Bu yüzden alan boşaltıldı: yerel geliştirme için gerekmiyor,
yalnızca yayınlama için gerekiyor.

Yayınlamak istediğinde iki seçeneğin var:

- **Kendi test projen** — kendi Sites projenin `project_id` değerini yaz.
- **Canlı Site360** — proje sahibinden gerçek `project_id` değerini iste ve
  yayınlamadan önce onunla teyitleş.

Ayrıca `"d1": "DB"` alanı, tahakkuk motorunun veritabanı bağlantısını talep
eder. İlk yayında platformun bu bağlantıyı sağlaması ve `drizzle/` altındaki
migration'ı uygulaması gerekir.

---

## Yardım

Depoda `CLAUDE.md` (mimari + değişmezler) ve `README.md` → "Periyodik Tahakkuk
Motoru" bölümü (tam davranış, API uçları, veri modeli) var.

Claude Code'a sorabileceklerin:

- *"CLAUDE.md ve README'yi oku, tahakkuk motorunun nasıl çalıştığını anlat."*
- *"npm test çalıştır ve sonucu özetle."*
- *"Yeni bir artış endeksi türü nasıl eklerim?"*
- *"Şu ekranı da canlı veriye bağla."*
