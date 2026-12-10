import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // Fotos de propuestas: llegan achicadas desde el navegador (máx. 3 MB, validado en el servidor).
      // Debajo del límite de 4,5 MB por pedido de Vercel.
      bodySizeLimit: "3.5mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
