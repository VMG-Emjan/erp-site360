/// <reference types="vite/client" />

import { sql } from "drizzle-orm";

import type { getDb } from "./index";

type Db = Awaited<ReturnType<typeof getDb>>;

/**
 * Küçük, ileri yönlü migration uygulayıcı.
 *
 * `drizzle-kit generate` çıktısı derleme zamanında paketlenir ve uygulanmamış
 * dosyalar sırayla çalıştırılır. İki sebeple gerekli:
 *  1. Yerel geliştirmede Miniflare D1'i boş açılır; şemayı kuran başka bir
 *     mekanizma yok (bu şablon wrangler.jsonc kullanmıyor).
 *  2. Kontrol düzlemi migration'ı uygulasa bile bu adım idempotenttir ve
 *     zaten uygulanmış dosyayı atlar.
 *
 * Eşzamanlı iki istek aynı anda kurmaya çalışabileceği için her ifade
 * IF NOT EXISTS'e çevrilir; yarış hâlinde ikinci istek hata almaz.
 */
const migrationFiles = import.meta.glob("../drizzle/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function idempotent(statement: string): string {
  return statement
    .replace(/^(?:\s*--[^\n]*(?:\n|$))+/, "")
    .trim()
    .replace(/^CREATE TABLE /i, "CREATE TABLE IF NOT EXISTS ")
    .replace(/^CREATE UNIQUE INDEX /i, "CREATE UNIQUE INDEX IF NOT EXISTS ")
    .replace(/^CREATE INDEX /i, "CREATE INDEX IF NOT EXISTS ")
    .replace(/^DROP INDEX /i, "DROP INDEX IF EXISTS ")
    .replace(/^DROP TABLE /i, "DROP TABLE IF EXISTS ");
}

/**
 * `ALTER TABLE ... ADD COLUMN` ve tablo yeniden kurulumu IF NOT EXISTS kabul
 * etmez. `_migrations` kaydı tek bir isolate içinde tekrarı önler ama iki
 * eşzamanlı istek aynı dosyayı birlikte başlatabilir; ikincisi "duplicate
 * column name" ile düşerse migration yarım kalmış sayılıp bir daha asla
 * uygulanmaz. Bu yüzden yalnız "zaten yapılmış" anlamına gelen hatalar
 * yutulur; başka her hata yukarı fırlar.
 */
const ALREADY_APPLIED = /duplicate column name|already exists|no such (index|table|column)/i;

let appliedInThisIsolate = false;

export async function ensureSchema(db: Db) {
  if (appliedInThisIsolate) return;

  await db.run(
    sql`CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at text NOT NULL)`,
  );

  const rows = (await db.all(sql`SELECT name FROM _migrations`)) as Array<{ name: string }>;
  const applied = new Set(rows.map((row) => row.name));

  for (const [path, content] of Object.entries(migrationFiles).sort(([left], [right]) => left.localeCompare(right))) {
    const name = path.split("/").pop() ?? path;
    if (applied.has(name)) continue;

    for (const rawStatement of content.split("--> statement-breakpoint")) {
      const statement = rawStatement.trim().replace(/;$/, "");
      if (!statement) continue;
      try {
        await db.run(sql.raw(idempotent(statement)));
      } catch (error) {
        let current: unknown = error;
        let alreadyApplied = false;
        for (let depth = 0; depth < 5 && current; depth += 1) {
          if (ALREADY_APPLIED.test(String(current))) alreadyApplied = true;
          current = current instanceof Error ? current.cause : undefined;
        }
        if (!alreadyApplied) throw error;
      }
    }

    await db.run(
      sql`INSERT OR IGNORE INTO _migrations (name, applied_at) VALUES (${name}, ${new Date().toISOString()})`,
    );
  }

  appliedInThisIsolate = true;
}
