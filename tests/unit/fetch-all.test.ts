import { describe, expect, it, vi } from "vitest";
import { fetchAll, MAX_PAGES, PAGE_SIZE } from "../../src/lib/fetch-all";

/** Simula una tabla de `total` filas que la API devuelve de a 1000. */
const table = (total: number) =>
  vi.fn(async (from: number, to: number) => ({
    data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => from + i),
    error: null,
  }));

describe("fetchAll", () => {
  it("con menos de una página, un solo pedido", async () => {
    const page = table(3);
    expect(await fetchAll(page)).toEqual({ data: [0, 1, 2], error: null });
    expect(page).toHaveBeenCalledTimes(1);
    expect(page).toHaveBeenCalledWith(0, PAGE_SIZE - 1);
  });

  it("pasa el límite de 1000 filas pidiendo por páginas", async () => {
    const page = table(2504);
    const { data, error } = await fetchAll(page);
    expect(error).toBeNull();
    expect(data).toHaveLength(2504);
    expect(data.at(-1)).toBe(2503);
    expect(page.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("justo 1000: pide una página más, vacía", async () => {
    const page = table(1000);
    expect((await fetchAll(page)).data).toHaveLength(1000);
    expect(page).toHaveBeenCalledTimes(2);
  });

  it("un error en cualquier página es un error", async () => {
    const page = vi.fn(async (from: number) =>
      from === 0 ? { data: Array(PAGE_SIZE).fill(1), error: null } : { data: null, error: "caída" },
    );
    expect(await fetchAll(page)).toEqual({ data: [], error: "caída" });
  });

  it("con un tope de páginas, para no quedar en un bucle", async () => {
    const page = vi.fn(async () => ({ data: Array(PAGE_SIZE).fill(1), error: null }));
    const { error } = await fetchAll(page);
    expect(error).toBeInstanceOf(Error);
    expect(page).toHaveBeenCalledTimes(MAX_PAGES);
  });
});
