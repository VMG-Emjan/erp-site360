/**
 * API girdisi doğrulama ve normalizasyon.
 *
 * Kurallar tarayıcıdan geldiği için hiçbir alan güvenilir kabul edilmez:
 * her enum beyaz listeye, her sayı sonlu aralığa, her dönem YYYY-MM biçimine
 * sıkıştırılır. Doğrulama motora değil buraya aittir — motor temiz veri bekler.
 */

import { comparePeriods, isPeriod } from "../period.ts";
import type { Direction, Frequency, RateMode, Rounding, TargetType } from "./engine.ts";

export const DIRECTIONS: Direction[] = ["income", "expense"];
export const TARGET_TYPES: TargetType[] = ["all-units", "block", "dues-group", "unit", "current-account"];
export const RATE_MODES: RateMode[] = ["none", "index", "manual"];
export const ROUNDINGS: Rounding[] = ["none", "nearest-1", "nearest-10", "up-10", "up-100"];
export const FREQUENCIES: Frequency[] = ["monthly", "quarterly", "yearly"];
export const RULE_STATUSES = ["active", "paused"] as const;
export const INDEX_KINDS = ["published", "fixed"] as const;

export type Validation<T> = { ok: true; value: T } | { ok: false; errors: string[] };

type Payload = Record<string, unknown>;

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function num(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function bool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  const candidate = text(value) as T;
  return allowed.includes(candidate) ? candidate : fallback;
}

export type RulePayload = {
  name: string;
  direction: Direction;
  targetType: TargetType;
  targetRef: string;
  category: string;
  baseAmount: number;
  useShareRatio: boolean;
  indexId: string | null;
  rateMode: RateMode;
  manualRate: number;
  rounding: Rounding;
  frequency: Frequency;
  dayOfMonth: number;
  startPeriod: string;
  endPeriod: string | null;
  descriptionTemplate: string;
  status: (typeof RULE_STATUSES)[number];
};

export function validateRule(input: unknown, knownIndexIds: string[]): Validation<RulePayload> {
  const payload = (input ?? {}) as Payload;
  const errors: string[] = [];

  const name = text(payload.name);
  if (name.length < 2) errors.push("Kural adı en az 2 karakter olmalı.");
  if (name.length > 80) errors.push("Kural adı en fazla 80 karakter olabilir.");

  const direction = oneOf(payload.direction, DIRECTIONS, "income");
  const targetType = oneOf(payload.targetType, TARGET_TYPES, "all-units");
  const targetRef = text(payload.targetRef);
  if (targetType !== "all-units" && targetRef === "") {
    errors.push("Seçilen hedef türü için hedef değeri zorunlu.");
  }

  const category = text(payload.category);
  if (category === "") errors.push("Gelir/gider türü zorunlu.");

  const baseAmount = num(payload.baseAmount, -1);
  if (!(baseAmount >= 0)) errors.push("Baz tutar 0 veya daha büyük bir sayı olmalı.");
  if (baseAmount > 100_000_000) errors.push("Baz tutar aşırı yüksek.");

  const rateMode = oneOf(payload.rateMode, RATE_MODES, "none");
  const rawIndexId = text(payload.indexId);
  const indexId = rawIndexId === "" ? null : rawIndexId;
  if (rateMode === "index") {
    if (!indexId) errors.push("Endeks modunda artış endeksi seçilmeli.");
    else if (!knownIndexIds.includes(indexId)) errors.push("Seçilen artış endeksi bulunamadı.");
  }

  const manualRate = num(payload.manualRate, 0);
  if (manualRate < -100 || manualRate > 1000) errors.push("Elle oran -100 ile 1000 arasında olmalı.");

  const rounding = oneOf(payload.rounding, ROUNDINGS, "none");
  const frequency = oneOf(payload.frequency, FREQUENCIES, "monthly");

  const dayOfMonth = Math.trunc(num(payload.dayOfMonth, 1));
  if (dayOfMonth < 1 || dayOfMonth > 31) errors.push("Ayın günü 1 ile 31 arasında olmalı.");

  const startPeriod = text(payload.startPeriod);
  if (!isPeriod(startPeriod)) errors.push("Başlangıç dönemi YYYY-AA biçiminde olmalı.");

  const rawEndPeriod = text(payload.endPeriod);
  const endPeriod = rawEndPeriod === "" ? null : rawEndPeriod;
  if (endPeriod && !isPeriod(endPeriod)) errors.push("Bitiş dönemi YYYY-AA biçiminde olmalı.");
  if (endPeriod && isPeriod(endPeriod) && isPeriod(startPeriod) && comparePeriods(endPeriod, startPeriod) < 0) {
    errors.push("Bitiş dönemi başlangıçtan önce olamaz.");
  }

  const descriptionTemplate = text(payload.descriptionTemplate, "") || "{donem} {kural}";
  if (descriptionTemplate.length > 160) errors.push("Açıklama şablonu en fazla 160 karakter olabilir.");

  const status = oneOf(payload.status, RULE_STATUSES, "active");

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      name,
      direction,
      targetType,
      targetRef,
      category,
      baseAmount,
      useShareRatio: bool(payload.useShareRatio),
      indexId: rateMode === "index" ? indexId : null,
      rateMode,
      manualRate,
      rounding,
      frequency,
      dayOfMonth,
      startPeriod,
      endPeriod,
      descriptionTemplate,
      status,
    },
  };
}

export type IndexPayload = {
  code: string;
  name: string;
  kind: (typeof INDEX_KINDS)[number];
  description: string;
  active: boolean;
};

export function validateIndex(input: unknown): Validation<IndexPayload> {
  const payload = (input ?? {}) as Payload;
  const errors: string[] = [];

  const code = text(payload.code).toLocaleUpperCase("tr").replace(/\s+/g, "-");
  if (!/^[A-ZÇĞİÖŞÜ0-9-]{2,20}$/.test(code)) {
    errors.push("Endeks kodu 2-20 karakter, harf/rakam/tire olmalı.");
  }

  const name = text(payload.name);
  if (name.length < 2) errors.push("Endeks adı en az 2 karakter olmalı.");
  if (name.length > 80) errors.push("Endeks adı en fazla 80 karakter olabilir.");

  const description = text(payload.description);
  if (description.length > 240) errors.push("Açıklama en fazla 240 karakter olabilir.");

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      code,
      name,
      kind: oneOf(payload.kind, INDEX_KINDS, "published"),
      description,
      active: bool(payload.active, true),
    },
  };
}

export type RatePayload = { period: string; rate: number; source: string; note: string };

export function validateRate(input: unknown): Validation<RatePayload> {
  const payload = (input ?? {}) as Payload;
  const errors: string[] = [];

  const period = text(payload.period);
  if (!isPeriod(period)) errors.push("Dönem YYYY-AA biçiminde olmalı.");

  const rate = num(payload.rate, Number.NaN);
  if (!Number.isFinite(rate)) errors.push("Oran sayı olmalı.");
  else if (rate < -100 || rate > 1000) errors.push("Oran -100 ile 1000 arasında olmalı.");

  const source = text(payload.source);
  if (source.length > 80) errors.push("Kaynak en fazla 80 karakter olabilir.");

  const note = text(payload.note);
  if (note.length > 200) errors.push("Not en fazla 200 karakter olabilir.");

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: { period, rate: Math.round(rate * 10000) / 10000, source, note } };
}

/** Önizleme ve elle çalıştırma için dönem listesi doğrulaması. */
export function validatePeriods(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter((entry) => isPeriod(entry))
    .slice(0, 24);
}
