/**
 * Workers ortam değişkenlerine tembel erişim.
 *
 * `cloudflare:workers` Node'da çözülemediği için statik import edilmez;
 * çalışma zamanı dışında çağrı boş değer döndürür ve gizli anahtar gerektiren
 * uçlar güvenli tarafta (kapalı) kalır.
 */
export async function readRuntimeEnv(key: string): Promise<string> {
  try {
    const specifier = "cloudflare:workers";
    const runtime = (await import(/* @vite-ignore */ specifier)) as {
      env?: Record<string, unknown>;
    };
    const value = runtime.env?.[key];
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}
