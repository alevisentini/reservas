"use client";

/** Abre el diálogo de impresión del navegador (la página tiene su propio formato para papel). */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="min-h-11 rounded-full border-2 border-azul bg-azul px-4 font-titulo text-[14px] tracking-wide text-crema"
    >
      Imprimir
    </button>
  );
}
