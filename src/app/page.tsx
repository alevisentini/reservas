import { SiteHeader } from "@/components/SiteHeader";

// Portada provisoria (fase 1). La cartelera de salidas llega en la fase 3.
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
            Guiadas y salidas por la ciudad y alrededores. Muy pronto vas a poder reservar tu lugar
            desde acá.
          </p>
        </div>
      </section>
    </>
  );
}
