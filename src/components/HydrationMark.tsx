"use client";

import { useEffect } from "react";

/**
 * Marca <html data-hydrated> cuando React ya tomó el control de la página.
 * Va al final del contenido de cada <Suspense>: el límite se hidrata entero, así que al
 * aparecer la marca los formularios ya responden. Lo usan los smoke tests e2e para no
 * tocar nada antes de tiempo (con la página sin hidratar, un click hace un envío nativo).
 */
export function HydrationMark() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "";
  }, []);
  return null;
}
