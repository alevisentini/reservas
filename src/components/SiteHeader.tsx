import Link from "next/link";

/** Banda roja con el Colgante y el logotipo, más la franja tricolor (como en la maqueta). */
export function SiteHeader({ nav }: { nav?: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-20 bg-rojo text-crema pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-[780px] items-center justify-between gap-3 px-4 py-2">
          <Link href="/" aria-label="CHIMITUR, inicio" className="flex min-h-11 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG de marca, sin optimización */}
            <img src="/brand/bridge.svg" alt="" width={50} height={26} className="w-[50px] flex-none" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/wordmark.svg" alt="" height={26} className="h-[26px] w-auto" />
          </Link>
          {nav ? <nav className="flex gap-1.5">{nav}</nav> : null}
        </div>
      </header>
      <div
        aria-hidden="true"
        className="h-2 bg-[linear-gradient(90deg,var(--color-rojo)_0_33.33%,#fff_33.33%_66.66%,var(--color-celeste)_66.66%)]"
      />
    </>
  );
}
