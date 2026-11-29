/**
 * Dönem (YYYY-MM) ve Europe/Istanbul saat aritmetiği.
 *
 * Zamanlayıcının tamamı bu dosyadaki saf fonksiyonlara dayanır; hiçbir yerde
 * sunucunun yerel saati kullanılmaz. Cloudflare Workers UTC çalışır, bu yüzden
 * dönem anahtarı ve "çalışma anı" daima IANA saat diliminden hesaplanır.
 */

export const TIME_ZONE = "Europe/Istanbul";

/** Tahakkukun tetiklendiği yerel saat (03:00). */
export const RUN_HOUR = 3;

export const MONTH_NAMES_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

export const SHORT_MONTH_NAMES_TR = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const partsFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Bir UTC anını Europe/Istanbul takvim parçalarına çevirir. */
export function zonedParts(date: Date): ZonedParts {
  const parts = partsFormatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");

  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour"),
    minute: read("minute"),
    second: read("second"),
  };
}

function zoneOffsetMs(date: Date) {
  const parts = zonedParts(date);
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - date.getTime();
}

/** Europe/Istanbul yerel saatini gerçek UTC anına çevirir (DST'ye dayanıklı). */
export function zonedTimeToUtc(year: number, month: number, day: number, hour = 0, minute = 0): Date {
  const naive = Date.UTC(year, month - 1, day, hour, minute, 0);
  const firstGuess = new Date(naive - zoneOffsetMs(new Date(naive)));
  return new Date(naive - zoneOffsetMs(firstGuess));
}

/** YYYY-MM biçim doğrulaması. */
export function isPeriod(value: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

/** Bir anın ait olduğu dönem (Europe/Istanbul takvimine göre). */
export function periodOf(date: Date): string {
  const { year, month } = zonedParts(date);
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function periodParts(period: string): { year: number; month: number } {
  return { year: Number(period.slice(0, 4)), month: Number(period.slice(5, 7)) };
}

/** Dönemi ay cinsinden mutlak sayıya çevirir; karşılaştırma ve fark için. */
export function periodIndex(period: string): number {
  const { year, month } = periodParts(period);
  return year * 12 + (month - 1);
}

export function periodFromIndex(value: number): string {
  const year = Math.floor(value / 12);
  const month = (value % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export function addPeriods(period: string, count: number): string {
  return periodFromIndex(periodIndex(period) + count);
}

export function comparePeriods(left: string, right: string): number {
  return periodIndex(left) - periodIndex(right);
}

/** start..end arası (ikisi dahil) dönem listesi. */
export function periodRange(start: string, end: string): string[] {
  const from = periodIndex(start);
  const to = periodIndex(end);
  if (to < from) return [];
  const result: string[] = [];
  for (let cursor = from; cursor <= to; cursor += 1) result.push(periodFromIndex(cursor));
  return result;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Ayın kısa olduğu durumlarda gün numarasını ay sonuna kırpar (31 → 30/28). */
export function clampDayOfMonth(period: string, dayOfMonth: number): number {
  const { year, month } = periodParts(period);
  return Math.min(Math.max(1, Math.trunc(dayOfMonth)), daysInMonth(year, month));
}

/** Dönemin vade tarihi: YYYY-MM-DD. */
export function dueDateOf(period: string, dayOfMonth: number): string {
  const { year, month } = periodParts(period);
  const day = clampDayOfMonth(period, dayOfMonth);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Dönemin tahakkuk anı: o ayın `dayOfMonth` günü, saat 03:00 Europe/Istanbul.
 * Bu an geçmeden dönem çalıştırılmaz — telafi mantığının referans noktasıdır.
 */
export function runMomentOf(period: string, dayOfMonth: number): Date {
  const { year, month } = periodParts(period);
  return zonedTimeToUtc(year, month, clampDayOfMonth(period, dayOfMonth), RUN_HOUR, 0);
}

export function formatPeriodTr(period: string): string {
  if (!isPeriod(period)) return period;
  const { year, month } = periodParts(period);
  return `${MONTH_NAMES_TR[month - 1]} ${year}`;
}

export function formatPeriodShortTr(period: string): string {
  if (!isPeriod(period)) return period;
  const { year, month } = periodParts(period);
  return `${SHORT_MONTH_NAMES_TR[month - 1]} ${year}`;
}

/** YYYY-MM-DD → "01 Ağu 2026". */
export function formatDateTr(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(value)) return value;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = value.slice(8, 10);
  return `${day} ${SHORT_MONTH_NAMES_TR[month - 1]} ${year}`;
}

/** ISO zaman damgasını Istanbul yerel "01 Ağu 2026 03:00" biçimine çevirir. */
export function formatTimestampTr(value: string): string {
  const date = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) return value;
  const parts = zonedParts(date);
  return `${String(parts.day).padStart(2, "0")} ${SHORT_MONTH_NAMES_TR[parts.month - 1]} ${parts.year} ${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}
