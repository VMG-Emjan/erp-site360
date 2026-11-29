"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import type { AccrualSnapshot } from "@/lib/accrual/snapshot";

type LiveDataValue = {
  snapshot: AccrualSnapshot;
  /** D1 bağlı ve şema hazır mı — false ise ekranlar demo veriye düşer. */
  live: boolean;
  refreshing: boolean;
  refresh: () => Promise<AccrualSnapshot>;
  /** Tek yerden JSON çağrısı: hata mesajı normalize edilir, sonra durum tazelenir. */
  call: (path: string, init?: RequestInit) => Promise<{ ok: boolean; data: Record<string, unknown>; error: string }>;
};

const LiveDataContext = createContext<LiveDataValue | null>(null);

export function LiveDataProvider({
  initialSnapshot,
  children,
}: {
  initialSnapshot: AccrualSnapshot;
  children: React.ReactNode;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/tahakkuk/ozet", { headers: { accept: "application/json" } });
      const payload = (await response.json()) as { snapshot?: AccrualSnapshot };
      if (payload.snapshot) {
        setSnapshot(payload.snapshot);
        return payload.snapshot;
      }
      return snapshot;
    } catch {
      return snapshot;
    } finally {
      setRefreshing(false);
    }
  }, [snapshot]);

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      try {
        const response = await fetch(path, {
          ...init,
          headers: { "content-type": "application/json", accept: "application/json", ...(init.headers ?? {}) },
        });
        const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
        const ok = response.ok && data.ok !== false;
        return {
          ok,
          data,
          error: ok ? "" : String(data.error ?? `İstek başarısız (${response.status}).`),
        };
      } catch (error) {
        return { ok: false, data: {}, error: error instanceof Error ? error.message : "Ağ hatası." };
      }
    },
    [],
  );

  const value = useMemo<LiveDataValue>(
    () => ({ snapshot, live: snapshot.available, refreshing, refresh, call }),
    [snapshot, refreshing, refresh, call],
  );

  return <LiveDataContext.Provider value={value}>{children}</LiveDataContext.Provider>;
}

export function useLiveData(): LiveDataValue {
  const value = useContext(LiveDataContext);
  if (!value) throw new Error("useLiveData yalnız LiveDataProvider içinde kullanılabilir.");
  return value;
}
