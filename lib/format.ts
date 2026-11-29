/** Türkçe para, yüzde ve oran biçimlendirme — sunucu ve istemcide ortak. */

const tryFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const wholeFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });

export function formatTry(value: number): string {
  return `₺${tryFormatter.format(Math.abs(value) < 0.005 ? 0 : value)}`;
}

/** Bakiye gösterimi: borç negatif, alacak pozitif işaretli. */
export function formatSignedTry(value: number): string {
  if (Math.abs(value) < 0.005) return "₺0";
  return value < 0 ? `-₺${tryFormatter.format(Math.abs(value))}` : `+₺${tryFormatter.format(value)}`;
}

export function formatCount(value: number): string {
  return wholeFormatter.format(value);
}

export function formatPercent(value: number, fractionDigits = 1): string {
  const formatter = new Intl.NumberFormat("tr-TR", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });
  return `%${formatter.format(value)}`;
}

export function ratio(part: number, whole: number): number {
  if (!whole) return 0;
  return (part / whole) * 100;
}
