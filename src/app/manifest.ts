import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CHIMITUR",
    short_name: "CHIMITUR",
    description: "Guiadas y salidas por Santa Fe con el Chimi Santafesino.",
    lang: "es-AR",
    start_url: "/",
    display: "standalone",
    background_color: "#FFF8EE",
    theme_color: "#C8281C",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
