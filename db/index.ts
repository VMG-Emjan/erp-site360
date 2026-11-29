import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

/** Workers global tipleri bu projede yüklü değil; bağlantı tipi drizzle imzasından alınır. */
type D1Binding = Parameters<typeof drizzle>[0];

type WorkersEnv = { DB?: D1Binding };

/**
 * `cloudflare:workers` yalnız Workers çalışma zamanında çözülebilen bir
 * modüldür; Node'da (örneğin sunucu render çıktısını doğrulayan testlerde)
 * statik import tüm modül grafiğini çökertir. Bu yüzden bağlantı tembel
 * yüklenir: ortam yoksa çağrı hata verir, modülün kendisi yüklenebilir kalır.
 */
async function readWorkersEnv(): Promise<WorkersEnv> {
  const specifier = "cloudflare:workers";
  const runtime = (await import(/* @vite-ignore */ specifier)) as { env?: WorkersEnv };
  return runtime.env ?? {};
}

export async function getDb() {
  let env: WorkersEnv = {};
  try {
    env = await readWorkersEnv();
  } catch {
    throw new Error(
      "Cloudflare çalışma zamanı bulunamadı; `cloudflare:workers` yalnız Workers/Miniflare içinde çözülebilir."
    );
  }

  if (!env.DB) {
    throw new Error(
      "Cloudflare D1 binding `DB` is unavailable. Set the `d1` field in .openai/hosting.json to `DB` or let your control plane inject the real binding values before using the database."
    );
  }

  return drizzle(env.DB, { schema });
}
