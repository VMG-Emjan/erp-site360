import { readRuntimeEnv } from "@/lib/accrual/env";
import { jsonFail, jsonOk, withDb } from "@/lib/accrual/http";
import { runAllTenantsDue } from "@/lib/accrual/service";
import { periodOf } from "@/lib/period";

export const dynamic = "force-dynamic";

const SECRET_ENV_KEY = "TAHAKKUK_TRIGGER_SECRET";

/** Uzunluk ve içerik farkını aynı sürede tüketen karşılaştırma. */
function safeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a[index] ^ b[index];
  return diff === 0;
}

function presentedSecret(request: Request): string {
  const header = request.headers.get("x-tahakkuk-secret");
  if (header) return header.trim();

  const authorization = request.headers.get("authorization") ?? "";
  if (authorization.toLowerCase().startsWith("bearer ")) return authorization.slice(7).trim();

  return "";
}

/**
 * Dış zamanlayıcı ucu.
 *
 * Bu barındırma katmanında Cloudflare Cron Trigger tanımlanamıyor, bu yüzden
 * tam saatli tetikleme dışarıdan gelir (örn. her ayın 1'i 03:00 Europe/Istanbul).
 * Uç, paylaşılan gizli anahtar olmadan ÇALIŞMAZ: anahtar tanımlı değilse istek
 * reddedilir. Gizli anahtar yalnızca istek başlığında taşınır, sorgu dizesinde
 * kabul edilmez — sorgu dizeleri erişim günlüklerine düşer.
 *
 * İş yükü `runAllDue` olduğu için tetikleyicinin kaç kez çağrıldığı önemsizdir:
 * dönem kilidi mükerrer tahakkuku engeller.
 */
async function handle(request: Request) {
  const expected = await readRuntimeEnv(SECRET_ENV_KEY);

  if (!expected) {
    return jsonFail(
      `Tetikleyici kapalı: ${SECRET_ENV_KEY} ortam değişkeni tanımlı değil. Anahtar tanımlanana kadar bu uç çalışmaz.`,
      503,
    );
  }

  const presented = presentedSecret(request);
  if (!presented || !safeEqual(presented, expected)) {
    return jsonFail("Yetkisiz tetikleyici isteği.", 401);
  }

  const now = new Date();
  return withDb(async (db) => {
    // Tetikleyici tek bir kiracıya değil, aktif tüm kiracılara aittir: dışarıdaki
    // zamanlayıcı kiracı listesini bilmez ve bilmemelidir.
    const results = await runAllTenantsDue(db, now, "external");
    const outcomes = results.flatMap((result) => result.outcomes);
    const written = outcomes.filter((outcome) => outcome.status === "success");

    return jsonOk({
      triggeredAt: now.toISOString(),
      period: periodOf(now),
      tenantCount: results.length,
      processedPeriods: written.length,
      skipped: outcomes.filter((outcome) => outcome.status === "skipped").length,
      failed: outcomes.filter((outcome) => outcome.status === "failed").length,
      entryCount: written.reduce((carry, outcome) => carry + outcome.entryCount, 0),
      tenants: results.map((result) => ({
        siteId: result.siteId,
        tenantName: result.tenantName,
        processedPeriods: result.outcomes.filter((outcome) => outcome.status === "success").length,
      })),
      outcomes,
    });
  });
}

export async function POST(request: Request) {
  return handle(request);
}

/** Bazı zamanlayıcı servisleri yalnız GET atabiliyor; gizli anahtar yine zorunlu. */
export async function GET(request: Request) {
  return handle(request);
}
