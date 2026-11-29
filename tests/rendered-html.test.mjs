/**
 * Sunucu render testleri.
 *
 * ## Kapsam kaybı — bilerek ve görünür
 *
 * Panel artık oturum ister. Node test ortamında Cloudflare D1 yoktur, bu
 * yüzden geçerli bir oturum üretilemez ve ~90 ekranın HTML çıktısı burada
 * DOĞRULANAMAZ. Eskiden bu dosya ekran gövdelerini render edip içerik
 * kontrolü yapıyordu; o iddialar sessizce silinmedi, aşağıda ikiye ayrıldı:
 *
 *  - Render edilebilen: giriş ekranı ve yetkisiz isteğin yönlendirmesi.
 *    Bu, artık en kritik davranış — kimliksiz kimse veri göremez.
 *  - Render edilemeyen: ekran içerikleri. Bunlar kaynak düzeyinde (menü
 *    modeli, benzersizlik) doğrulanmaya devam eder; gerçek HTML doğrulaması
 *    için Miniflare destekli bir entegrasyon testi gerekir — açık iş.
 */

import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const templateRoot = new URL("../", import.meta.url);

async function render(path = "/", init = {}) {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(`http://localhost${path}`, { headers: { accept: "text/html" }, ...init }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("oturumsuz istek panele giremez, giriş ekranına yönlenir", async () => {
  const protectedPaths = [
    "/",
    "/admin",
    "/mesken/site",
    "/mesken/bloklar",
    "/finans/gider/yeni",
    "/finans/gider/otomatiklestirme",
    "/finans/tanimlar/artis-endeksi",
    "/iletisim/sms/gecmis",
    "/muhasebe/bilanco",
    "/raporlar/kar-zarar",
  ];

  for (const path of protectedPaths) {
    const response = await render(path);
    assert.equal(response.status, 307, `${path} korunmuyor`);
    const location = response.headers.get("location") ?? "";
    assert.match(location, /^\/giris\?devam=/, `${path} giriş ekranına göndermiyor: ${location}`);
    assert.equal(
      decodeURIComponent(new URL(location, "http://localhost").searchParams.get("devam") ?? ""),
      path,
      `${path} için dönüş adresi korunmadı`,
    );
  }
});

test("yönlendirme yanıtı hiçbir kiracı verisi sızdırmaz", async () => {
  const response = await render("/finans/gider/otomatiklestirme");
  const body = await response.text();
  // Yönlendirme gövdesi boş ya da minimum olmalı; ekran içeriği basılmamalı.
  assert.doesNotMatch(body, /Esma Caddesi Sitesi|Otomatikleştirme|tahakkuk/i);
});

test("giriş ekranı sunucu tarafında oluşur", async () => {
  const response = await render("/giris");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Site360 \| Site ve Apartman Yönetimi<\/title>/i);
  assert.match(html, /Panele giriş/);
  assert.match(html, /E-posta/);
  assert.match(html, /Parola/);
  assert.doesNotMatch(html, /codex-preview|Building your site|react-loading-skeleton/i);
});

test("giriş ekranı dönüş adresini yalnız site içi yollar için kabul eder", async () => {
  const html = await (await render("/giris?devam=https://kotu.example/calin")).text();

  // Framework, RSC bootstrap yükünde isteğin ham sorgu dizesini yansıtır; bu
  // bir yönlendirme hedefi değildir. Ölçtüğümüz şey, dış adresin forma
  // `returnTo` olarak GEÇMEMESİ — giriş sonrası kimse başka siteye atılamaz.
  assert.doesNotMatch(
    html,
    /returnTo[^}]{0,40}kotu\.example/,
    "dış adres giriş formuna dönüş hedefi olarak geçmiş",
  );
  assert.match(html, /returnTo\\?":\\?"\/\\?"/, "dönüş hedefi güvenli varsayılana düşmemiş");
});

test("sayfalar oturum kapısından geçer", async () => {
  const [page, slugPage, admin, layout, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/[...slug]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/admin/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /requireTenantSession/);
  assert.match(page, /buildSnapshot\(session\.siteId\)/);
  assert.match(slugPage, /requireTenantSession/);
  assert.match(slugPage, /buildSnapshot\(session\.siteId\)/);
  assert.match(admin, /requirePlatformSession/);
  assert.match(layout, /Site360 \| Site ve Apartman Yönetimi/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  await assert.rejects(access(new URL("../app/_sites-preview", templateRoot)));
});

test("buildSnapshot kiracı kimliği olmadan çağrılamaz", async () => {
  const snapshot = await readFile(new URL("../lib/accrual/snapshot.ts", import.meta.url), "utf8");
  assert.match(snapshot, /export async function buildSnapshot\(\s*siteId: string/);
  assert.match(snapshot, /if \(!siteId\) return emptySnapshot/);
});

test("yeni seed edilen kiracı telafi kısıtlamasına takılmaz", async () => {
  // Regresyon: kurallardan ÖNCE yazılmış bir telafi zaman damgası, yeni
  // kiracının panelini kısıtlama süresi dolana kadar bomboş gösteriyordu.
  const snapshot = await readFile(new URL("../lib/accrual/snapshot.ts", import.meta.url), "utf8");
  assert.match(snapshot, /const seed = await ensureSeed\(db, siteId\)/);
  assert.match(snapshot, /ensureCatchUp\(db, siteId, new Date\(\), \{ force: seed\.seeded \}\)/);
});

test("artış endeksi ekranı menüye ve yönlendirmeye eklendi", async () => {
  const model = await readFile(new URL("../app/site360-model.ts", import.meta.url), "utf8");
  assert.match(model, /item\("index-definitions", "Artış Endeksi Tanımları", "\/finans\/tanimlar\/artis-endeksi"/);
});

test("menü ekran kimlikleri ve yolları benzersizdir", async () => {
  const model = await readFile(new URL("../app/site360-model.ts", import.meta.url), "utf8");
  const entries = [...model.matchAll(/item\("([^"]+)",\s*"[^"]+",\s*"([^"]+)"/g)];
  const ids = entries.map((entry) => entry[1]);
  const paths = entries.map((entry) => entry[2]);

  assert.ok(entries.length >= 80, `Beklenen menü kapsamı bulunamadı: ${entries.length}`);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(paths).size, paths.length);
});

test("menü yolları giriş ve admin rotalarıyla çakışmaz", async () => {
  const model = await readFile(new URL("../app/site360-model.ts", import.meta.url), "utf8");
  const paths = [...model.matchAll(/item\("[^"]+",\s*"[^"]+",\s*"([^"]+)"/g)].map((entry) => entry[1]);

  for (const reserved of ["/giris", "/admin"]) {
    assert.ok(
      !paths.some((path) => path === reserved || path.startsWith(`${reserved}/`)),
      `${reserved} bir menü ekranıyla çakışıyor`,
    );
  }
});
