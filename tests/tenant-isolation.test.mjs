/**
 * Kiracı izolasyonu — kaynak denetimi.
 *
 * D1'de satır düzeyi güvenlik yoktur; izolasyon tamamen sorguya eklenen
 * `site_id` koşuluna bağlıdır ve bir `WHERE` unutmak sessizce bir sitenin
 * finansal verisini başka bir siteye sızdırır. Çalışma zamanı testi için
 * Node'da D1 yok, bu yüzden kural KAYNAK ÜZERİNDEN zorlanır: kiracıya ait
 * tablolara dokunan her ifadenin yakınında bir kapsam koşulu bulunmalı.
 *
 * Bu test bir tip denetleyici değildir; kasıtlı olarak dar ve okunabilir
 * tutulmuştur. Yeni bir kiracı tablosu eklendiğinde TENANT_TABLES listesine
 * yazılmalıdır — liste güncellenmezse test yeni tabloyu korumaz.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(join(root, relative), "utf8");

/** Kiracıya ait Drizzle tablo değişkenleri. */
const TENANT_TABLES = [
  "units",
  "ledgerEntries",
  "automationRules",
  "automationRuns",
  "automationPeriodLocks",
  "systemState",
  "indexDefinitions",
  "indexRates",
];

/** Kapsam koşulu sayılan ifadeler. */
const SCOPE_MARKERS = ["owned(", "shared(", "siteId", "site_id", "PLATFORM_SCOPE"];

/**
 * Kapsamı dışarıdan gelen dosyalar.
 *
 * `metrics.ts` kasten kiracılar arasını okur ve yalnız `withPlatform`
 * kapısından çağrılır; bu yüzden taramadan muaftır, ama muafiyeti burada
 * görünür olsun diye adıyla yazılmıştır.
 */
const CROSS_TENANT_BY_DESIGN = ["lib/platform/metrics.ts"];

test("şemadaki her kiracı tablosunda site_id kolonu var", () => {
  const schema = read("db/schema.ts");

  for (const table of TENANT_TABLES) {
    const start = schema.indexOf(`export const ${table} = sqliteTable(`);
    assert.notEqual(start, -1, `${table} şemada bulunamadı`);
    const body = schema.slice(start, schema.indexOf("sqliteTable(", start + 40) === -1 ? schema.length : start + 3000);
    const definition = body.slice(0, body.indexOf("\n);") + 3);
    assert.match(definition, /site_id/, `${table} tablosunda site_id kolonu yok`);
  }
});

test("units benzersizliği site_id içerir", () => {
  const schema = read("db/schema.ts");
  assert.match(
    schema,
    /uniqueIndex\("units_site_block_door_unique"\)\.on\(\s*table\.siteId/,
    "units benzersiz indeksi site_id ile başlamıyor; iki site aynı blok/kapıyı paylaşamaz",
  );
  assert.doesNotMatch(
    schema,
    /units_block_door_unique/,
    "eski global (block, door_no) benzersizliği hâlâ duruyor",
  );
});

test("dönem kilidi hâlâ (rule_id, period) üzerinde benzersiz", () => {
  const schema = read("db/schema.ts");
  assert.match(
    schema,
    /uniqueIndex\("automation_period_locks_unique"\)\.on\(table\.ruleId, table\.period\)/,
    "mükerrer tahakkuku engelleyen benzersizlik değişmiş",
  );
});

test("service.ts içindeki her kiracı sorgusu kapsam koşulu taşır", () => {
  const source = read("lib/accrual/service.ts");
  const lines = source.split("\n");
  const problems = [];

  lines.forEach((line, index) => {
    for (const table of TENANT_TABLES) {
      // İlgilendiğimiz yer: sorgunun tabloyu adlandırdığı ifade.
      const touches =
        line.includes(`.from(${table})`) ||
        line.includes(`.delete(${table})`) ||
        line.includes(`.update(${table})`);
      if (!touches) continue;

      // Kapsam koşulu aynı satırda ya da onu izleyen zincirde olabilir.
      const window = lines.slice(index, index + 8).join(" ");
      const scoped = SCOPE_MARKERS.some((marker) => window.includes(marker));
      if (!scoped) problems.push(`${index + 1}: ${line.trim()}`);
    }
  });

  assert.deepEqual(problems, [], `kapsamsız kiracı sorgusu:\n${problems.join("\n")}`);
});

test("kiracı panelinden platform metriklerine sızıntı yok", () => {
  const tenantFiles = [
    "lib/accrual/service.ts",
    "lib/accrual/snapshot.ts",
    "app/live-screens.ts",
    "app/Site360App.tsx",
  ];

  for (const file of tenantFiles) {
    assert.doesNotMatch(
      read(file),
      /platform\/metrics/,
      `${file} kiracılar-arası okuma yapan metrics modülünü import ediyor`,
    );
  }

  // Muafiyet listesi gerçekten var olan bir dosyayı işaret etmeli.
  for (const file of CROSS_TENANT_BY_DESIGN) {
    assert.match(read(file), /withPlatform|requirePlatformSession|kiracı sınırını aşar/i);
  }
});

test("kiracı uçları oturumdan kapsam alır, istekten değil", () => {
  const routes = [
    "app/api/tahakkuk/calistir/route.ts",
    "app/api/tahakkuk/kurallar/route.ts",
    "app/api/tahakkuk/kurallar/[id]/route.ts",
    "app/api/tahakkuk/endeksler/route.ts",
    "app/api/tahakkuk/endeksler/[id]/route.ts",
    "app/api/tahakkuk/endeksler/[id]/oranlar/route.ts",
    "app/api/tahakkuk/geri-al/route.ts",
    "app/api/tahakkuk/onizleme/route.ts",
    "app/api/tahakkuk/tahsilat/route.ts",
  ];

  for (const route of routes) {
    const source = read(route);
    assert.match(source, /withTenant\(/, `${route} withTenant kapısını kullanmıyor`);
    assert.doesNotMatch(
      source,
      /payload\.siteId|searchParams\.get\("siteId"\)/,
      `${route} kiracı kimliğini istekten okuyor`,
    );
  }
});

test("platform uçları platform kapısı ister", () => {
  const source = read("app/api/admin/kiracilar/route.ts");
  assert.match(source, /withPlatform\(/);
  assert.doesNotMatch(source, /withTenant\(|withDb\(/);
});

test("oturum jetonu veritabanına ham yazılmaz", () => {
  const source = read("lib/auth/session.ts");
  assert.match(source, /tokenDigest/, "jeton özeti üretilmiyor");
  assert.match(source, /id: await tokenDigest\(token\)/, "oturum satırının anahtarı jeton özeti değil");
});
