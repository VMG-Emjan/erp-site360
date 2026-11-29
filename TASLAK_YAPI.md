# Site360 — Taslak Yapı

Site360, site ve apartman yönetimi için bir web paneli. Tek kurulum birden çok
siteye hizmet eder: her site yöneticisi yalnız kendi sitesini görür, biz
(platform) ise ayrı bir panelden tüm müşterileri izleriz.

Bu belge projenin **iskeletini** anlatır: hangi parça ne işe yarar, veri nereden
gelip nereye gider, ne bitti, ne demo, ne yapılmadı. Ayrıntılar için en alttaki
belge listesine bakın.

> **Sözlük (belgede geçen terimler)**
> - **Kiracı (tenant):** Sistemi kullanan müşteri — bir site, apartman veya yönetim şirketi.
> - **Tahakkuk:** Bir daireye borç yazmak (ör. "Eylül aidatı 1.500 ₺" fişi kesmek).
> - **Fiş:** Tek bir borç/alacak kaydı.
> - **Dönem:** Ay anahtarı, `2026-09` gibi.
> - **Endeks:** Aidat artış oranlarının tutulduğu tanım (TÜFE, sabit %10 vb.).
> - **Demo veri:** Ekranda görünen ama veritabanına bağlı olmayan sunum verisi.

---

## 1. Durum özeti

| Parça | Durum |
|---|---|
| Giriş ekranı (e-posta + parola) ve rol yönlendirmesi | ✅ Çalışıyor |
| Çok kiracılı yapı (her site yalnız kendi verisini görür) | ✅ Çalışıyor, testle korunuyor |
| Platform paneli `/admin` — müşteri sayısı, büyüklük, tahsilat sağlığı | ✅ Çalışıyor |
| Periyodik tahakkuk motoru (aidat/gider fişlerini otomatik üretir) | ✅ Çalışıyor, gerçek veritabanına yazar |
| Canlı veriye bağlı ekranlar | ✅ 20 ekran (`CANLI VERİ` rozetli) |
| Kalan ~73 ekran | 🟡 Demo — görünür ve tıklanır ama kayıt yapmaz (`DEMO VERİ` rozetli) |
| Platform defteri (abonelik, bize kesilen fatura, POS komisyonu, kar-zarar) | ❌ Yapılmadı — `/admin`'de bilerek `BAĞLI DEĞİL` |
| Giriş denemesi sınırı (kaba kuvvete karşı) | ❌ Yapılmadı |

---

## 2. Büyük resim

```
  Tarayıcı
     │
     ▼
┌──────────────────────────────────────────────┐
│  Cloudflare Worker  (sunucu kodu burada koşar)│
│                                              │
│   Sayfalar (app/)  ──►  Kapılar (lib/auth)   │
│        │                 oturum var mı?      │
│        │                 rol ne?             │
│        ▼                                     │
│   İş mantığı (lib/accrual, lib/platform)     │
│        │                                     │
└────────┼─────────────────────────────────────┘
         ▼
   Cloudflare D1  (SQLite tabanlı veritabanı)
```

- Sunucu tarafı bir sayfa isteğinde önce oturumu kontrol eder, sonra o sitenin
  verisini veritabanından okuyup tek paket halinde tarayıcıya gönderir.
- Tarayıcı tarafı tek bir uygulamadır (`Site360App`); menüde gezinirken sayfa
  yeniden yüklenmez, sadece orta alan değişir.

---

## 3. Kim nereye girer

```
                    /giris   (tek giriş ekranı)
                        │
                 e-posta + parola
                        │
            ┌───────────┴────────────┐
      site yöneticisi          platform yöneticisi
      (tenant_admin /          (platform_admin,
       tenant_user)             site_id = "_platform")
            │                        │
            ▼                        ▼
      /  Site360 paneli          /admin  platform paneli
      yalnız kendi sitesi        tüm müşterilerin özeti
```

| Rol | Gördüğü panel | Göremediği |
|---|---|---|
| `platform_admin` | `/admin` | Sitelerin panelleri (kiracı ucuna yazamaz → 403) |
| `tenant_admin` / `tenant_user` | `/` (Site360 paneli) | `/admin` (kendi paneline geri yönlenir), başka sitenin verisi |
| Oturumsuz ziyaretçi | Yalnız `/giris` | Her şey (→ `/giris`'e yönlenir) |

---

## 4. Ekran yerleşimi

### 4.1 Site360 paneli (site yöneticisinin gördüğü)

```
┌────────────┬──────────────────────────────────────────────────┐
│ S Site360  │ ☰  ⌕ Kişi Ara...              ?  🔔  Profil ▾    │ ← üst bar
│ YÖNETİM    ├──────────────────────────────────────────────────┤
│            │  Sayfa başlığı + açıklama        [＋ Yeni kayıt] │ ← PageHead
│ GENEL      │                                                  │
│  Anasayfa  │  ┌────────┐┌────────┐┌────────┐┌────────┐        │ ← mini
│  Bildirim  │  │ özet 1 ││ özet 2 ││ özet 3 ││ özet 4 │        │   istatistik
│  Zeka      │  └────────┘└────────┘└────────┘└────────┘        │
│            │                                                  │
│ YÖNETİM    │  ┌──────────────────────────────── CANLI VERİ ┐   │ ← veri kaynağı
│  ▸ Notlar  │  │ Filtre ▾  Filtre ▾  Ara...   CSV Excel PDF │   │   rozeti
│  ▸ Mesken  │  │────────────────────────────────────────────│   │
│  ▸ Çalışan │  │ tablo satırları (sayfa başına 5)           │   │
│ FİNANS     │  │────────────────────────────────────────────│   │
│  ▸ Finans  │  │ 12 kayıttan 1–5      [Önceki] 1 [Sonraki]  │   │
│  ▸ Rapor   │  └────────────────────────────────────────────┘   │
│ OPERASYON  │                                                  │
│  ▸ Site    │                                                  │
│  ▸ İletişim│                                                  │
│  ▸ Banka   │                                                  │
│  ▸ Muhasebe│                                                  │
└────────────┴──────────────────────────────────────────────────┘
  sol menü          orta alan — ekran türüne göre değişir
```

Mobilde sol menü gizlenir, `☰` ile açılır.

### 4.2 Platform paneli `/admin` (bizim gördüğümüz)

```
┌──────────────────────────────────────────────────────────────┐
│ S Site360 PLATFORM                  ad / e-posta   [Çıkış]   │
├──────────────────────────────────────────────────────────────┤
│ Müşteri ve gelir paneli                     [＋ Yeni müşteri]│
│ Kayıtlı siteler, büyüklükleri ve tahsilat sağlığı.           │
│                                                              │
│ ┌─ Bizim alacağımız ──── BAĞLI DEĞİL ┐┌─ Müşterilerin ──────┐ │
│ │ abonelik, fatura, POS komisyonu,   ││ tahsilat sağlığı    │ │
│ │ kar-zarar → henüz tablo yok, boş   ││ kiracı / blok /     │ │
│ │                                    ││ bölüm / alacak / %  │ │
│ └────────────────────────────────────┘└─────────────────────┘ │
│        ↑ İKİ AYRI DEFTER — asla tek toplamda birleşmez         │
│                                                              │
│ ┌─ Kayıtlı müşteriler ─────────────────────────────────────┐ │
│ │ Site adı | kullanıcı | blok | bölüm | alacak | tahsilat% │ │
│ └──────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

"＋ Yeni müşteri" formu, site kaydını ve o sitenin ilk yöneticisini **birlikte**
oluşturur (yöneticisiz site kimsenin giremediği ölü kayıt olurdu).

---

## 5. Ekran haritası

Menü tek dosyada veri olarak tanımlıdır: `app/site360-model.ts`.
Toplam **93 ekran** (3 genel + 90 menü ekranı).

| Bölüm | Menü grubu | Ekran | Canlı olanlar |
|---|---|---|---|
| GENEL | — | 3 | Anasayfa kartları |
| YÖNETİM | Notlar & Liste | 3 | — |
| YÖNETİM | Mesken Tanımlama | 4 | Kişi (Site Sakini) |
| YÖNETİM | Çalışan Yönetimi | 3 | — |
| FİNANS | Finansal İşlemler (Gelir 9 · Gider 7 · Tanımlar 10) | 26 | Bağımsız Gelir Listesi, İcra Takibi, Ödenmemiş Giderler, Tüm Gider Listesi, Detaylı Cari Paneli, **Otomatikleştirme**, **Artış Endeksi Tanımları**, Gelir Türü, Gider Türü |
| FİNANS | Raporlamalar | 19 | Detaylı Borç Listesi, Gelir Bakiyeleri, Dönemsel Borçlar, Vadesini Geçirenler, Gider Dağılımı, Mesken Finansal Durumu, Cari Borçlar, Gelir Gider Tablosu, Kar-Zarar Endeksi |
| OPERASYON | Site / Apartman | 5 | — |
| OPERASYON | İletişim (SMS · WhatsApp · E-posta · Anket) | 19 | — (gönderimler simülasyon) |
| OPERASYON | Banka Entegrasyonu | 4 | — |
| OPERASYON | Muhasebe | 7 | — |

Hangi ekranın canlı olduğu tek yerde yazılıdır: `app/live-screens.ts`
(`LIVE_TABLE_SCREENS` + `LIVE_REPORT_SCREENS`). Bir ekranı canlıya bağlamak =
bu listeye eklemek + veriyi o ekranın tablo şekline çeviren fonksiyonu yazmak.

**Ekran nasıl seçilir:** her ekranın bir `kind` (tür) alanı var.
`Site360App.tsx` bu türe bakıp orta alana doğru gövdeyi koyar:

```
kind = dashboard           → Anasayfa
kind = automation          → Otomatikleştirme (kural listesi + sihirbaz)
kind = index-definitions   → Artış Endeksi Tanımları
kind = report              → Rapor ekranı
kind = send / message-...  → İletişim ekranı
kind = bank-*              → Banka ekranı
kind = account-plan / ...  → Muhasebe ekranı
formu tanımlı olanlar      → Form ekranı (SİMÜLASYON)
geri kalan her şey         → Liste ekranı (tablo)
```

---

## 6. Klasör yapısı

Yalnız elle yazılan dosyalar. `node_modules/`, `dist/`, `.next/`, `.vinext/`,
`.wrangler/` derleme ve yerel çalışma çıktısıdır, düzenlenmez.

```
site360/
│
├── app/                          SAYFALAR VE EKRANLAR
│   ├── page.tsx                  "/" — oturumu kontrol et, Site360 panelini aç
│   ├── [...slug]/page.tsx        diğer tüm panel adresleri (aynı panel, farklı ekran)
│   ├── giris/                    giriş ekranı + form
│   ├── admin/                    platform paneli (AdminPanel.tsx)
│   ├── Site360App.tsx            panelin kendisi: sol menü, üst bar, ekran seçici
│   ├── site360-model.ts          menü ağacı — 93 ekranın adı, adresi, türü
│   ├── site360-content.ts        demo tablo/form/rapor içeriği
│   ├── live-screens.ts           canlı ekran listesi + veri → tablo çevirisi
│   ├── live-data.tsx             sunucudan gelen veri paketini ekranlara dağıtır
│   ├── ui-kit.tsx                ortak parçalar (başlık, rozet, form alanı)
│   ├── screens/                  büyük ekranlar: Otomatikleştirme, Kural Sihirbazı,
│   │                             Artış Endeksi Tanımları
│   ├── globals.css               tüm stil
│   ├── chatgpt-auth.ts           şablondan kalan ChatGPT girişi — KULLANILMIYOR
│   └── api/                      SUNUCU UÇLARI (bkz. bölüm 9)
│       ├── auth/                 giriş, çıkış, ilk kurulum
│       ├── admin/kiracilar/      müşteri listesi + yeni müşteri
│       └── tahakkuk/             endeks, kural, önizleme, çalıştır, geri al, tahsilat
│
├── lib/                          İŞ MANTIĞI
│   ├── auth/                     parola, oturum, sayfa kapıları
│   ├── tenant/                   kiracı sınırı: owned() / shared()
│   ├── platform/metrics.ts       /admin sayıları — kiracılar arası TEK okuma yeri
│   ├── accrual/                  tahakkuk motoru (bkz. bölüm 8)
│   ├── period.ts                 dönem ve saat hesabı (Europe/Istanbul)
│   ├── d1.ts                     toplu yazmaları D1 sınırına göre parçalar
│   └── format.ts                 para/tarih biçimleme
│
├── db/                           VERİTABANI
│   ├── schema.ts                 tüm tablolar
│   ├── migrate.ts                şemayı ilk istekte otomatik kurar
│   └── index.ts                  veritabanı bağlantısı
├── drizzle/                      şema değişiklik dosyaları (0000, 0001)
│
├── tests/                        OTOMATİK TESTLER (bkz. bölüm 10)
├── worker/index.ts               Cloudflare giriş noktası (şablondan)
├── outputs/                      yayın paketleri (.tar.gz)
├── .openai/hosting.json          yayın ayarı — GERÇEK canlı projeyi işaret eder
├── .dev.vars                     gizli anahtarlar — git'e girmez
│
├── CLAUDE.md                     mimari + bozulmaması gereken kurallar
├── DEVIR_NOTU.md                 5 Eylül devir notu: ne, neden, ne eksik
├── KURULUM.md                    sıfırdan kurulum
└── README.md                     tahakkuk motorunun tam davranışı
```

---

## 7. Veri modeli

**11 tablo**, üç grupta. Müşteriye ait her tabloda `site_id` kolonu vardır;
her sorgu bu kolonla daraltılır.

```
KİMLİK                    TAHAKKUK                         DURUM
──────                    ────────                         ─────
tenants  (müşteriler)     index_definitions  (endeksler)   system_state
   │                           │                           (son tarama,
   ▼                           ▼                            seed sürümü)
users    (kullanıcılar)   index_rates  (aylık oranlar)
   │                           │
   ▼                           ▼
sessions (açık oturumlar) automation_rules  (kurallar) ──► units (daireler)
                               │
                   ┌───────────┼──────────────┐
                   ▼           ▼              ▼
     automation_period_locks  automation_runs  ledger_entries
     (kural+dönem kilidi)     (çalıştırma      (fişler — finans
                               geçmişi)          ekranları buradan okur)
```

| Tablo | Ne tutar |
|---|---|
| `tenants` | Müşteri siteler: ad, kısa ad, durum (deneme/aktif/askıda), plan, iletişim |
| `users` | Giriş yapan kişiler: e-posta, rol, parola özeti |
| `sessions` | Açık oturumlar (tarayıcıdaki anahtar değil, onun özeti) |
| `units` | Daireler / bağımsız bölümler: blok, kapı no, sakin, malik/kiracı, aidat grubu, arsa payı |
| `index_definitions` | Artış endeksleri (TÜFE, SABIT-10) |
| `index_rates` | Endeksin aylık oranları |
| `automation_rules` | Otomatik tahakkuk kuralları: kime, ne kadar, hangi sıklıkla |
| `automation_period_locks` | "Bu kural bu ay çalıştı" kilidi — aynı ay iki kez borç yazılmasını engeller |
| `automation_runs` | Her çalıştırmanın kaydı (geri alındı mı, hangi oranla) |
| `ledger_entries` | Üretilen fişler |
| `system_state` | İç durum bilgisi |

**Paylaşılan veri:** TÜFE her sitede aynı olduğu için tek satırdır ve
`site_id = "_platform"` taşır. Tüm siteler okur, hiçbiri değiştiremez.

**İki defter kuralı:** `ledger_entries` **müşterinin** defteridir (sakinlerin
aidat borcu). **Bizim** defterimiz (abonelik, fatura, POS komisyonu) henüz yok.
İkisi farklı paradır, hiçbir ekranda toplanmaz.

---

## 8. Tahakkuk motoru — nasıl çalışır

```
  Endeks (TÜFE)          Kural ("Aylık aidat")
  aylık oranlar    ◄──── baz tutar 1.500 ₺, her ayın 1'i,
       │                 tüm daireler, arsa payıyla çarp
       │                        │
       └──────────┬─────────────┘
                  ▼
        Dönem geldi mi? (her ayın günü 03:00, İstanbul saati)
                  │
                  ▼
        tutar = baz × (1 + oran₁) × (1 + oran₂) × ...
                  │
                  ▼
   ┌─────────────── tek atomik yazım ───────────────┐
   │  kilit (kural+dönem)  +  çalıştırma  +  fişler │  ← ya hepsi ya hiçbiri
   └────────────────────────────────────────────────┘
                  │
                  ▼
      Finans ekranları ve raporlar fişleri okur
```

**Tetikleme iki yoldan gelir:**
1. **Telafi taraması:** her sayfa açılışında (en fazla 5 dakikada bir) kaçan
   dönem varsa sırayla kapatılır. Sunucu aylarca kapalı kalsa da dönem atlanmaz.
2. **Dış tetikleyici:** `/api/tahakkuk/run` — dışarıdaki bir zamanlayıcı gizli
   anahtarla çağırır (önerilen: her ayın 1'i 03:00).

İkisi aynı motoru çağırır; kilit tablosu sayesinde kaç kez tetiklenirse
tetiklensin aynı ay bir kez yazılır.

**Kullanıcı tarafında:** kural 4 adımlı sihirbazla kurulur (temel bilgi → hedef
daireler → tutar ve artış → zamanlama). Kaydetmeden **önizleme** yapılabilir
(hiçbir şey yazmaz). Yanlış çalıştırma **geri alınabilir**: fişler silinmez,
iptal işaretlenir, gerekçe zorunludur.

**Katmanlar:**

| Dosya | Görevi |
|---|---|
| `lib/accrual/engine.ts` | Saf hesap — veritabanına dokunmaz, bu yüzden tek başına test edilir |
| `lib/accrual/service.ts` | Veritabanına okuma/yazma, atomik çalıştırma, geri alma |
| `lib/accrual/dto.ts` | Tarayıcıdan gelen veriyi doğrular |
| `lib/accrual/snapshot.ts` | Sunucudan ekrana giden tek veri paketi |
| `lib/period.ts` | Tüm tarih hesabı İstanbul saatiyle (sunucu UTC çalışır) |

---

## 9. Sunucu uçları (API)

| Uç | Kim çağırır | İşi |
|---|---|---|
| `POST /api/auth/giris` | herkes | Giriş, oturum çerezi yazar |
| `POST /api/auth/cikis` | oturumlu | Çıkış |
| `POST /api/auth/kurulum` | bir kez, gizli anahtarla | İlk platform yöneticisini açar, sonra kalıcı kapanır |
| `GET/POST /api/admin/kiracilar` | platform yöneticisi | Müşteri listesi / yeni müşteri |
| `GET /api/tahakkuk/ozet` | site | Ekranların okuduğu veri paketi |
| `/api/tahakkuk/endeksler` (+ `/:id`, `/:id/oranlar`) | site | Endeks ve oran ekle/değiştir/sil |
| `/api/tahakkuk/kurallar` (+ `/:id`) | site | Kural ekle/değiştir/sil |
| `POST /api/tahakkuk/onizleme` | site | Kuru çalıştırma — yazmaz |
| `POST /api/tahakkuk/calistir` | site | Elle çalıştır |
| `POST /api/tahakkuk/geri-al` | site | Çalıştırmayı geri al |
| `POST /api/tahakkuk/tahsilat` | site | Fişleri ödendi işaretle |
| `POST/GET /api/tahakkuk/run` | dış zamanlayıcı, gizli anahtarla | Zamanlanmış çalıştırma |

Site uçları kiracı kimliğini **her zaman oturumdan** alır; istekle gelen
`siteId` hiçbir yerde okunmaz.

---

## 10. Güvenlik ve testler

**Kiracı sınırı** — veritabanında satır düzeyi koruma olmadığı için izolasyon
tamamen sorgudaki `site_id` koşuluna bağlıdır. Bu yüzden:
- Daraltma elle yazılmaz, `lib/tenant/scope.ts` üzerinden geçer
  (`owned()` = yalnız kendi · `shared()` = kendi + ortak TÜFE).
- Bir test, iş mantığı dosyasını tarayıp daraltmasız sorgu kalmadığını doğrular.

**Parola ve oturum** — parola PBKDF2-SHA256 ile (210.000 tur) özetlenir;
tarayıcıdaki oturum anahtarı veritabanında düz değil, özet olarak durur.
Yanlış parola ile olmayan kullanıcı aynı hata mesajını alır.

**Gizli anahtarlar** — iki tane (`TAHAKKUK_TRIGGER_SECRET`,
`ADMIN_BOOTSTRAP_SECRET`), `.dev.vars` içinde. Tanımlı değilse ilgili uç
çalışmaz (503) — güvenli tarafta kapalı.

**Testler** (`npm test`) — 5 dosya:

| Dosya | Neyi doğrular |
|---|---|
| `accrual-engine.test.mjs` | Motor hesapları: saat dilimi, dönem, bileşik oran, yuvarlama, mükerrer engeli |
| `tenant-isolation.test.mjs` | Kiracı sınırı: her tabloda `site_id`, daraltmasız sorgu yok |
| `d1-limits.test.mjs` | D1'in 100 parametre sınırı ve toplu yazmaların parçalanması |
| `rendered-html.test.mjs` | Oturumsuz kişi panele giremez, giriş ekranı açılır |
| `password-compat.test.mjs` | Parola özetinin barındırma ortamında aynı sonucu vermesi |

---

## 11. Teknoloji

| Araç | Ne işe yarar |
|---|---|
| **vinext** | Next.js'in Cloudflare üzerinde çalışan uyarlaması — sayfa ve adres sistemi |
| **React 19** | Ekran bileşenleri |
| **Tailwind 4** | Stil altyapısı |
| **Cloudflare Worker** | Sunucu kodunun çalıştığı bulut ortamı |
| **Cloudflare D1** | Veritabanı (SQLite tabanlı) |
| **Drizzle** | Tabloları kod içinde tanımlama ve sorgulama aracı |
| **Miniflare** | D1'in bilgisayarda taklidi — yerelde hesap/kurulum gerekmez |
| **OpenAI Sites** | Barındırma (yayın) |

Çalıştırmak için yalnız Node.js 22.13+ gerekir: `npm install` → `npm run dev`.

---

## 12. Sıradaki iş

1. **Platform defteri (Kapı 3)** — müşterinin asıl istediği ekran.
   `subscriptions` (abonelik), `platform_invoices` (bizim kestiğimiz fatura),
   `pos_settlements` (POS'a yatan / komisyon / net) tabloları kurulacak,
   POS dosyası içeri aktarılacak, `/admin`'deki "Bizim alacağımız" kutusu
   dolacak. **Başlamadan önce gerçek POS settlement dosyasının formatı gerekli.**
2. **Gerçek iyzico bağlantısı (Kapı 4)** — dosya aktarımından sonra.
3. **Demo ekranları canlıya bağlama** — bir dikey (aidat → tahsilat → rapor)
   zaten uçtan uca gerçek; kalan ~73 ekran yol haritası.
4. **Giriş denemesi sınırı** ekleme.
5. **Ekran testleri** — oturum kapısı yüzünden 93 ekranın içerik testi yapılamıyor;
   Miniflare destekli entegrasyon testi gerekiyor.
6. **Artık kayıt** — `tnt_legacy_demo` sitesinin kullanıcısı yok; ya yönetici
   açılmalı ya silinmeli.

> ⚠️ `.openai/hosting.json` gerçek canlı projeyi işaret eder. Yayınlama geri
> alınamaz biçimde canlı siteyi değiştirir — yalnız bilerek yapılır.

---

## 13. Diğer belgeler

| Belge | Ne zaman okunur |
|---|---|
| `CLAUDE.md` | Kod değiştirmeden önce — bozulmaması gereken 9 kural ve tuzaklar |
| `DEVIR_NOTU.md` | Projeyi devralırken — kararların gerekçesi, nasıl doğrulandığı |
| `KURULUM.md` | Sıfırdan kurarken — adım adım + denenecek 2 dakikalık akış |
| `README.md` | Tahakkuk motorunun tam davranışı, oran formülü, API ayrıntısı |
