import Link from "next/link";

/**
 * "No existe" dentro del panel. Se usa en lugar de notFound() en el contenido que va dentro de
 * <Suspense>: ahí la respuesta ya empezó a enviarse y la página genérica de 404 no se ve en el HTML.
 */
export function NotFoundNote({ what, backHref, backLabel }: { what: string; backHref: string; backLabel: string }) {
  return (
    <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
      <strong className="mb-1 block font-titulo text-lg font-normal text-azul">
        No encontramos {what}
      </strong>
      <p className="mb-3">Puede que se haya borrado o que el enlace esté mal.</p>
      <Link href={backHref} className="inline-flex min-h-11 items-center text-azul underline">
        {backLabel}
      </Link>
    </div>
  );
}
