export type ScreenDef = {
  id: string;
  title: string;
  path: string;
  kind: string;
  description: string;
  category?: string;
  family: string;
  groupId: string;
};

type ItemInput = Omit<ScreenDef, "family" | "groupId">;

export type NavGroup = {
  id: string;
  label: string;
  icon: string;
  section: "YÖNETİM" | "FİNANS" | "OPERASYON";
  family: string;
  items: ScreenDef[];
};

const item = (id: string, title: string, path: string, kind: string, description: string, category?: string): ItemInput => ({ id, title, path, kind, description, category });
const group = (id: string, label: string, icon: string, section: NavGroup["section"], family: string, items: ItemInput[]): NavGroup => ({
  id, label, icon, section, family, items: items.map((entry) => ({ ...entry, family, groupId: id })),
});

export const dashboardScreen: ScreenDef = { id: "dashboard", title: "Anasayfa", path: "/", kind: "dashboard", description: "Site yönetim özeti", family: "Genel", groupId: "general" };
export const notificationScreen: ScreenDef = { id: "notifications", title: "Bildirimler", path: "/bildirimler", kind: "notifications", description: "Sistem ve yönetim bildirimleri", family: "Genel", groupId: "general" };
export const aiScreen: ScreenDef = { id: "ai", title: "Site360 Zeka", path: "/zeka", kind: "ai", description: "Demo yönetim asistanı", family: "Genel", groupId: "general" };

export const navGroups: NavGroup[] = [
  group("notes", "Notlar & Liste", "▤", "YÖNETİM", "Yönetim", [
    item("note-create", "Not Ekle", "/yonetim/notlar/yeni", "note-create", "Yeni yönetim notu oluşturun"),
    item("note-list", "Not Listesi", "/yonetim/notlar", "note-list", "Kayıtlı yönetim notlarını takip edin"),
    item("plate-list", "Plaka Listesi", "/yonetim/plakalar", "plate-list", "Site araç ve plaka kayıtları"),
  ]),
  group("residences", "Mesken Tanımlama", "▦", "YÖNETİM", "Yönetim", [
    item("site-list", "Site Yönetimi", "/mesken/site", "site-list", "Kayıtlı siteleri yönetin"),
    item("block-list", "Blok / Bina Yönetimi", "/mesken/bloklar", "block-list", "Siteye bağlı blok ve binaları yönetin"),
    item("unit-list", "Mesken Yönetimi", "/mesken/bagimsiz-bolumler", "unit-list", "Bağımsız bölüm ve daireleri yönetin"),
    item("person-list", "Kişi (Site Sakini)", "/mesken/kisiler", "person-list", "Malik ve kiracı iletişim kayıtları"),
  ]),
  group("employees", "Çalışan Yönetimi", "♙", "YÖNETİM", "Yönetim", [
    item("employee-list", "Çalışan Listesi", "/calisanlar/liste", "employee-list", "Çalışan özlük ve görev bilgileri"),
    item("attendance", "Puantaj Yönetimi", "/calisanlar/puantaj", "attendance", "Aylık çalışma ve izin takibi"),
    item("payroll", "Bordro Yönetimi", "/calisanlar/bordro", "payroll", "Ücret ve bordro kayıtları"),
  ]),
  group("finance", "Finansal İşlemler", "₺", "FİNANS", "Finans", [
    item("income-collection", "Gelir Tahsilat", "/finans/gelir/tahsilat", "income-collection", "Mesken bakiyelerinden demo tahsilat girin", "GELİR"),
    item("income-debit", "Gelir Borçlandır", "/finans/gelir/borclandir", "income-debit", "Seçilen meskeni gelir kalemiyle borçlandırın", "GELİR"),
    item("unit-bulk-debit", "Bağımsız Bölüm Borçlandır", "/finans/gelir/bagimsiz-bolumleri-borclandir", "unit-bulk-debit", "Bağımsız bölümlere tutar dağıtın", "GELİR"),
    item("mass-income-debit", "Toplu Gelir Borçlandır", "/finans/gelir/toplu-borclandir", "mass-income-debit", "Tüm siteye toplu gelir tahakkuku oluşturun", "GELİR"),
    item("excel-income", "Excel ile Borçlandır", "/finans/gelir/excel", "excel-income", "Excel şablonu üzerinden demo aktarım yapın", "GELİR"),
    item("meter-tracking", "Sayaç Takibi", "/finans/gelir/sayac", "meter-tracking", "Su, elektrik ve doğalgaz sayaçlarını izleyin", "GELİR"),
    item("iyzico-transfer", "İyzico Transfer Durumu", "/finans/gelir/iyzico", "iyzico-transfer", "Demo ödeme transfer durumlarını görüntüleyin", "GELİR"),
    item("independent-income", "Bağımsız Gelir Listesi", "/finans/gelir/bagimsiz-gelir", "independent-income", "Mesken bazlı gelir hareketleri", "GELİR"),
    item("enforcement", "İcra Takibi", "/finans/gelir/icra", "enforcement", "Gecikmiş alacak dosyalarını izleyin", "GELİR"),
    item("expense-create", "Yeni Gider Oluştur", "/finans/gider/yeni", "expense-create", "Cari ve gider türü seçerek gider oluşturun", "GİDER"),
    item("expense-unpaid", "Ödenmemiş Giderler", "/finans/gider/odenmemis", "expense-unpaid", "Vadesi gelen giderleri takip edin", "GİDER"),
    item("expense-list", "Tüm Gider Listesi", "/finans/gider/liste", "expense-list", "Tüm gider hareketlerini görüntüleyin", "GİDER"),
    item("current-panel", "Detaylı Cari Paneli", "/finans/gider/cari", "current-panel", "Tedarikçi ve cari hesap bakiyeleri", "GİDER"),
    item("cash-transfer", "Kasalar Arası Transfer", "/finans/gider/transfer", "cash-transfer", "Demo kasalar arasında tutar aktarın", "GİDER"),
    item("automation", "Otomatikleştirme", "/finans/gider/otomatiklestirme", "automation", "Periyodik tahakkuk kuralları, önizleme ve çalıştırma geçmişi", "GİDER"),
    item("advanced-finance", "Gelişmiş Seçenekler", "/finans/gider/gelismis", "advanced-finance", "Toplu düzeltme ve dönem işlemleri", "GİDER"),
    item("index-definitions", "Artış Endeksi Tanımları", "/finans/tanimlar/artis-endeksi", "index-definitions", "Kuralların oran okuduğu endeks tanımları", "TANIMLAMALAR"),
    item("dues-group", "Aidat Grubu", "/finans/tanimlar/aidat-grubu", "dues-group", "Aidat grupları ve dönem tutarları", "TANIMLAMALAR"),
    item("cash-definitions", "Kasa Tanımlamaları", "/finans/tanimlar/kasa", "cash-definitions", "Nakit ve banka kasaları", "TANIMLAMALAR"),
    item("income-types", "Gelir Türü", "/finans/tanimlar/gelir-turu", "income-types", "Gelir hesap kalemleri", "TANIMLAMALAR"),
    item("expense-types", "Gider Türü", "/finans/tanimlar/gider-turu", "expense-types", "Gider hesap kalemleri", "TANIMLAMALAR"),
    item("current-list", "Cari Listesi", "/finans/tanimlar/cariler", "current-list", "Tedarikçi ve cari kartları", "TANIMLAMALAR"),
    item("payment-methods", "Ödeme Yöntemleri", "/finans/tanimlar/odeme-yontemleri", "payment-methods", "Nakit, havale ve kart yöntemleri", "TANIMLAMALAR"),
    item("finance-settings", "Finansal Ayarlar", "/finans/tanimlar/ayarlar", "finance-settings", "Vade, yuvarlama ve dönem tercihleri", "TANIMLAMALAR"),
    item("online-payment-settings", "Online Ödeme Ayarları", "/finans/tanimlar/online-odeme", "online-payment-settings", "Demo çevrimiçi ödeme yapılandırması", "TANIMLAMALAR"),
    item("iyzico-receivable", "İyzico Alacak / Transfer", "/finans/tanimlar/iyzico", "iyzico-receivable", "Demo alacak ve transfer mutabakatı", "TANIMLAMALAR"),
  ]),
  group("reports", "Raporlamalar", "▥", "FİNANS", "Raporlama", [
    item("report-account-summary", "Hesap Özeti", "/raporlar/hesap-ozeti", "report", "Dönemsel hesap hareketleri"),
    item("report-debt-detail", "Detaylı Borç Listesi", "/raporlar/detayli-borclar", "report", "Blok ve mesken bazlı borç görünümü"),
    item("report-profit-loss", "Kar-Zarar Endeksi", "/raporlar/kar-zarar", "report", "Gelir ve gider performansı"),
    item("report-cash-movements", "Kasa Hareketleri", "/raporlar/kasa-hareketleri", "report", "Kasaya göre giriş ve çıkışlar"),
    item("report-transaction-ledger", "İşlem Dökümü", "/raporlar/islem-dokumu", "report", "Tüm finans işlem günlüğü"),
    item("report-income-expense", "Gelir Gider Tablosu", "/raporlar/gelir-gider", "report", "Aylık gelir-gider karşılaştırması"),
    item("report-auditor", "Denetmen Raporu", "/raporlar/denetmen", "report", "Denetim için doğrulama özeti"),
    item("report-late-interest", "Gecikme Faizi Raporu", "/raporlar/gecikme-faizi", "report", "Tahakkuk eden gecikme faizleri"),
    item("report-monthly-interest", "Aylık Gecikme Faizi", "/raporlar/aylik-gecikme-faizi", "report", "Aylara göre faiz hareketleri"),
    item("report-general-ledger", "Defter-i Kebir", "/raporlar/defteri-kebir", "report", "Hesap kodu bazlı büyük defter"),
    item("report-unit-finance", "Mesken Finansal Durumu", "/raporlar/mesken-finansal", "report", "Seçili meskenin finansal özeti"),
    item("report-person-finance", "Kişi Finansal Durumu", "/raporlar/kisi-finansal", "report", "Kişi bazlı borç ve ödeme geçmişi"),
    item("report-income-balances", "Gelir Bakiyeleri", "/raporlar/gelir-bakiyeleri", "report", "Gelir türlerine göre kalan bakiyeler"),
    item("report-overdue", "Vadesini Geçirenler", "/raporlar/vadesini-gecirenler", "report", "Vadesi geçen meskenler"),
    item("report-periodic-debts", "Dönemsel Borçlar", "/raporlar/donemsel-borclar", "report", "Döneme göre borç dağılımı"),
    item("report-all-site-debts", "Site Borçlarının Tümü", "/raporlar/site-borclari", "report", "Siteye ait tüm gider borçları"),
    item("report-overdue-site-debts", "Vadesi Geçen Borçlar", "/raporlar/vadesi-gecen-site-borclari", "report", "Vadesi geçen cari borçlar"),
    item("report-current-debts", "Cari Borçlar", "/raporlar/cari-borclar", "report", "Cari hesap borç bakiyeleri"),
    item("report-expense-distribution", "Gider Dağılımı", "/raporlar/gider-dagilimi", "report", "Gider türlerinin yüzdesel dağılımı"),
  ]),
  group("operations", "Site / Apartman", "⌂", "OPERASYON", "Operasyon", [
    item("decision-book", "Karar Defteri", "/operasyon/karar-defteri", "decision-book", "Yönetim kurulu kararları"),
    item("assets", "Demirbaş Yönetimi", "/operasyon/demirbaslar", "assets", "Ortak alan demirbaşları"),
    item("assignments", "Zimmet Yönetimi", "/operasyon/zimmetler", "assignments", "Çalışan zimmet kayıtları"),
    item("faults", "Arıza Bildirimleri", "/operasyon/arizalar", "faults", "Arıza talepleri ve çözüm durumu"),
    item("tenders", "İhaleler", "/operasyon/ihaleler", "tenders", "Teklif ve ihale süreçleri"),
  ]),
  group("communication", "İletişim", "✉", "OPERASYON", "İletişim", [
    item("sms-units", "Dairelere Gönder", "/iletisim/sms/daireler", "send", "Daire bazlı SMS simülasyonu", "SMS"),
    item("sms-people", "Kişilere Gönder", "/iletisim/sms/kisiler", "send", "Kişi bazlı SMS simülasyonu", "SMS"),
    item("sms-debt", "Borç Hatırlatma Gönder", "/iletisim/sms/borc-hatirlatma", "send", "Borç hatırlatma SMS simülasyonu", "SMS"),
    item("sms-all", "Toplu Mesaj (Tüm Siteler)", "/iletisim/sms/toplu", "send", "Tüm sitelere SMS simülasyonu", "SMS"),
    item("sms-history", "SMS Geçmişi", "/iletisim/sms/gecmis", "message-history", "SMS gönderim kayıtları", "SMS"),
    item("wa-units", "Dairelere Gönder", "/iletisim/whatsapp/daireler", "send", "Daire bazlı WhatsApp simülasyonu", "WHATSAPP"),
    item("wa-people", "Kişilere Gönder", "/iletisim/whatsapp/kisiler", "send", "Kişi bazlı WhatsApp simülasyonu", "WHATSAPP"),
    item("wa-debt", "Borç Hatırlatma Gönder", "/iletisim/whatsapp/borc-hatirlatma", "send", "WhatsApp borç hatırlatma simülasyonu", "WHATSAPP"),
    item("wa-all", "Toplu Mesaj (Tüm Siteler)", "/iletisim/whatsapp/toplu", "send", "Tüm sitelere WhatsApp simülasyonu", "WHATSAPP"),
    item("wa-history", "WhatsApp Geçmişi", "/iletisim/whatsapp/gecmis", "message-history", "WhatsApp gönderim kayıtları", "WHATSAPP"),
    item("email-units", "Dairelere Gönder", "/iletisim/eposta/daireler", "send", "Daire bazlı e-posta simülasyonu", "E-POSTA"),
    item("email-people", "Kişilere Gönder", "/iletisim/eposta/kisiler", "send", "Kişi bazlı e-posta simülasyonu", "E-POSTA"),
    item("email-debt", "Borç Hatırlatma Gönder", "/iletisim/eposta/borc-hatirlatma", "send", "E-posta borç hatırlatma simülasyonu", "E-POSTA"),
    item("email-all", "Toplu E-Posta", "/iletisim/eposta/toplu", "send", "Tüm sitelere e-posta simülasyonu", "E-POSTA"),
    item("announcement-list", "Duyuru Listele", "/iletisim/duyurular", "announcement-list", "Duyuru kayıtları", "E-POSTA"),
    item("survey-create", "Yeni Anket Oluştur", "/iletisim/anket/yeni", "survey-create", "Yeni anket taslağı hazırlayın", "ANKET & TALEP"),
    item("survey-list", "Anket Listele", "/iletisim/anketler", "survey-list", "Anket ve katılım sonuçları", "ANKET & TALEP"),
    item("complaints", "Dilek & Şikayet Kutusu", "/iletisim/talepler", "complaints", "Sakin talepleri ve durumları", "ANKET & TALEP"),
    item("emergency", "Acil Durum", "/iletisim/acil-durum", "emergency", "Acil durum bildirimi simülasyonu", "ANKET & TALEP"),
  ]),
  group("banking", "Banka Entegrasyonu", "◫", "OPERASYON", "Entegrasyon", [
    item("bank-how", "Nasıl Çalışır?", "/banka/nasil-calisir", "bank-how", "Banka eşleştirme süreci"),
    item("bank-unmatched", "Tanımlanamayan İşlemler", "/banka/tanimlanamayan", "bank-unmatched", "Eşleşme bekleyen demo hareketleri"),
    item("bank-success", "Başarılı İşlemler", "/banka/basarili", "bank-success", "Başarıyla eşleşen demo hareketleri"),
    item("bank-settings", "Banka Tanımlamaları", "/banka/tanimlamalar", "bank-settings", "Demo banka hesap tanımları"),
  ]),
  group("accounting", "Muhasebe", "◧", "OPERASYON", "Muhasebe", [
    item("account-plan", "Hesap Planı", "/muhasebe/hesap-plani", "account-plan", "Tek düzen hesap planı"),
    item("journal", "Yevmiye Defteri", "/muhasebe/yevmiye", "journal", "Muhasebe fişleri ve yevmiye kayıtları"),
    item("ledger", "Muavin Hesap (Kebir)", "/muhasebe/kebir", "ledger", "Hesap bazlı borç ve alacak hareketleri"),
    item("trial-balance", "Mizan", "/muhasebe/mizan", "trial-balance", "Hesap bakiyeleri ve denge kontrolü"),
    item("income-statement", "Gelir Tablosu", "/muhasebe/gelir-tablosu", "income-statement", "Dönem gelir ve gider tablosu"),
    item("balance-sheet", "Bilanço", "/muhasebe/bilanco", "balance-sheet", "Varlık ve kaynak özeti"),
    item("period-close", "Dönem Kapanışı", "/muhasebe/donem-kapanisi", "period-close", "Dönem kontrol ve kapatma adımları"),
  ]),
];

export const allScreens: ScreenDef[] = [dashboardScreen, notificationScreen, aiScreen, ...navGroups.flatMap((entry) => entry.items)];

export function normalizePath(path: string) {
  if (!path || path === "/") return "/";
  return path.split("?")[0].replace(/\/+$/, "") || "/";
}

export function screenFromPath(path: string) {
  const normalized = normalizePath(path);
  return allScreens.find((screen) => screen.path === normalized) ?? dashboardScreen;
}
