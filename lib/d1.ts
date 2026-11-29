/**
 * D1'in bağlı parametre tavanı.
 *
 * Cloudflare D1 tek bir SQL ifadesinde en fazla 100 bağlı parametre kabul
 * eder. Bu tavan beklenenden çok erken gelir çünkü sınır satır değil
 * PARAMETRE sayısıdır: çok satırlı bir INSERT'te satır × kolon çarpılır,
 * yani 10 kolonlu bir tabloya 10 satır yazmak zaten tavandır. Aşıldığında
 * hata "too many SQL variables" olarak gelir ve tüm `db.batch()` düşer —
 * yani bir dönemin tahakkuku tamamen yazılmaz.
 *
 * Burası saf hesaptır: veritabanı, ağ veya Workers bağımlılığı yoktur, bu
 * yüzden `node --test` ile doğrudan test edilebilir.
 */

export const D1_MAX_BINDINGS = 100;

/**
 * Toplu yazmayı güvenli parçalara böler.
 *
 * `columns` satır başına bağlanan parametre sayısıdır. İki parametrelik pay
 * bırakılır: aynı ifadeye eklenen `WHERE` koşulları (örneğin kiracı
 * daraltması) da aynı bütçeden harcar.
 */
export function chunkForD1<T>(rows: T[], columns: number): T[][] {
  const perStatement = Math.max(1, Math.floor((D1_MAX_BINDINGS - 2) / Math.max(1, columns)));
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += perStatement) {
    chunks.push(rows.slice(index, index + perStatement));
  }
  return chunks;
}

/** Bir parçanın gerçekten tavanın altında kaldığını doğrular (test ve denetim için). */
export function bindingsOf(rowCount: number, columns: number): number {
  return rowCount * columns;
}
