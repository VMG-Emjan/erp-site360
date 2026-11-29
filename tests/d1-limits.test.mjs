/**
 * D1 bağlı parametre tavanı.
 *
 * Bu test bir regresyondan doğdu: `units` tablosuna `site_id` eklenince
 * 10 satırlık seed INSERT'i 90 parametreden 100'e çıktı ve D1 "too many SQL
 * variables" ile TÜM batch'i düşürdü. Görünen sonuç sessizdi — yeni kiracının
 * paneli 200 dönüyor ama bomboş açılıyordu. Tabloya kolon eklemek, ilgisiz
 * görünen bir toplu yazmayı bozabilir; bu yüzden hesap testle sabitlendi.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

import { bindingsOf, chunkForD1, D1_MAX_BINDINGS } from "../lib/d1.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("tek satırı sığan her tabloda parçalar tavanın altında kalır", () => {
  // 98'den fazla kolonlu bir tabloda TEK satır bile tavanı aşar; bunu
  // parçalayıcı çözemez, o bir şema sorunudur. Bizim en geniş tablomuz
  // (automation_rules) 23 kolon, yani sınırın çok altında.
  for (const columns of [1, 4, 9, 10, 16, 23, 50, 98]) {
    const rows = Array.from({ length: 500 }, (_, index) => index);
    for (const chunk of chunkForD1(rows, columns)) {
      assert.ok(
        bindingsOf(chunk.length, columns) <= D1_MAX_BINDINGS,
        `${columns} kolonda ${chunk.length} satır tavanı aşıyor`,
      );
    }
  }
});

test("tek satırı sığmayan tabloda parçalayıcı satır başına iner ve sessiz kalmaz", () => {
  // Tavanı aşan kolon sayısında yapılabilecek en iyi şey satır başına bir
  // ifadedir; bu da yetmiyorsa sorun şemadadır ve INSERT yine düşer.
  const chunks = chunkForD1([1, 2, 3], 120);
  assert.deepEqual(chunks, [[1], [2], [3]]);
  assert.ok(bindingsOf(1, 120) > D1_MAX_BINDINGS, "bu senaryo gerçekten tavanı aşmalı");
});

test("hiçbir satır kaybolmaz veya çoğalmaz", () => {
  const rows = Array.from({ length: 37 }, (_, index) => `r${index}`);
  const flat = chunkForD1(rows, 10).flat();
  assert.deepEqual(flat, rows);
});

test("boş liste boş parça listesi verir", () => {
  assert.deepEqual(chunkForD1([], 10), []);
});

test("kolon sayısı tavanı aşsa bile satır başına en az bir parça üretilir", () => {
  const chunks = chunkForD1([1, 2, 3], 400);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks, [[1], [2], [3]]);
});

test("regresyon: 10 kolonlu 10 satırlık seed tek ifadede kalmaz", () => {
  // site_id eklendikten sonraki gerçek units seed'i.
  const chunks = chunkForD1(Array.from({ length: 10 }), 10);
  assert.ok(chunks.length > 1, "units seed hâlâ tek ifadede; D1 tavanı aşılır");
});

test("service.ts toplu yazmaları parçalayıcıdan geçirir", () => {
  const source = readFileSync(join(root, "lib/accrual/service.ts"), "utf8");

  // Parçalanmamış çok satırlı INSERT bırakılmamalı.
  for (const table of ["units", "indexRates", "automationRules"]) {
    const direct = new RegExp(`db\\.insert\\(${table}\\)\\.values\\(\\s*(SEED_|\\[)`);
    assert.doesNotMatch(source, direct, `${table} toplu insert'i parçalanmamış`);
  }

  assert.match(source, /chunkForD1\(/, "service.ts parçalayıcıyı kullanmıyor");
  assert.match(source, /for \(const idChunk of chunkForD1\(entryIds, 1\)\)/, "IN listesi parçalanmıyor");
});
