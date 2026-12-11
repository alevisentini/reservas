// La API de Supabase corta cada respuesta en 1000 filas (max_rows). Para listas que pueden
// pasar ese número, se piden por páginas hasta traer todo. Cada consulta tiene que tener un
// orden estable (si no, una página puede repetir o saltear filas).

export const PAGE_SIZE = 1000;
/** Tope de seguridad: 50 páginas (50.000 filas). Si se llega, se avisa como error. */
export const MAX_PAGES = 50;

type PageResult<T> = { data: T[] | null; error: unknown };

/** Trae todas las filas pidiendo `page(desde, hasta)` (inclusive, como `.range()`). */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
): Promise<{ data: T[]; error: unknown }> {
  const rows: T[] = [];
  for (let n = 0; n < MAX_PAGES; n++) {
    const from = n * PAGE_SIZE;
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) return { data: [], error };
    const chunk = data ?? [];
    rows.push(...chunk);
    if (chunk.length < PAGE_SIZE) return { data: rows, error: null };
  }
  return { data: [], error: new Error(`Más de ${MAX_PAGES * PAGE_SIZE} filas`) };
}
