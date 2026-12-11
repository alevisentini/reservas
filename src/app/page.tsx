import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { ListingCard } from "@/components/ListingCard";
import { SiteHeader } from "@/components/SiteHeader";
import { loadListings } from "./listings-data";

// Home: portada de marca (estática) y cartelera de próximas salidas (en cada pedido).
export default function Home() {
  return (
    <>
      <SiteHeader />
      <section className="overflow-hidden bg-rojo text-crema">
        <div className="mx-auto grid max-w-[780px] gap-1.5 px-4 pt-[18px] pb-[26px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/bridge.svg"
            alt=""
            width={440}
            height={230}
            className="-mb-1 h-auto w-full max-w-[440px] justify-self-center"
          />
          <span className="-rotate-4 justify-self-start font-mano text-[28px] leading-none text-oro">
            con el Chimi
          </span>
          <h1 className="font-display text-[clamp(34px,9.5vw,64px)] leading-[1.02] text-crema text-shadow-escalonada">
            Salí a conocer Santa Fe
          </h1>
          <p className="mt-2 max-w-[36ch] text-[17px]">
            Guiadas y salidas por la historia, los mitos y los rincones de Santa Fe. Elegí tu salida y
            nos vemos ahí.
          </p>
        </div>
      </section>
      <main className="mx-auto w-full max-w-[780px] px-4 pt-[26px] pb-16">
        <h2 className="mb-3.5 flex items-center gap-2.5 font-titulo text-[14px] tracking-[0.06em] text-rojo after:h-0.5 after:flex-1 after:bg-linea">
          Próximas salidas
        </h2>
        <Suspense fallback={<p className="text-gris">Cargando salidas…</p>}>
          <Listings />
          <HydrationMark />
        </Suspense>
      </main>
    </>
  );
}

async function Listings() {
  const result = await loadListings();

  if (!result.ok) {
    return (
      <p role="alert" className="rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px]">
        No pudimos cargar las salidas. Recargá la página en un ratito.
      </p>
    );
  }

  if (result.listings.length === 0) {
    const instagram = result.instagram.replace(/^@/, "");
    return (
      <div className="rounded-2xl border-[2.5px] border-dashed border-linea px-5 py-8 text-center text-gris">
        <strong className="mb-1 block font-titulo text-lg font-normal text-azul">
          Se vienen nuevas salidas
        </strong>
        {instagram ? (
          <>
            Seguí a{" "}
            <a
              href={`https://www.instagram.com/${encodeURIComponent(instagram)}/`}
              className="font-semibold text-azul underline"
            >
              @{instagram}
            </a>{" "}
            para enterarte primero.
          </>
        ) : (
          "Volvé pronto para enterarte de las próximas."
        )}
      </div>
    );
  }

  return (
    <ul className="grid gap-[22px]">
      {result.listings.map((listing) => (
        <li key={listing.proposalId}>
          <ListingCard listing={listing} coverUrl={result.covers.get(listing.proposalId) ?? null} />
        </li>
      ))}
    </ul>
  );
}
