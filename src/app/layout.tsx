import type { Metadata, Viewport } from "next";
import { Bungee, Bungee_Inline, Caveat_Brush, Rubik } from "next/font/google";
import "./globals.css";

const bungeeInline = Bungee_Inline({
  variable: "--font-bungee-inline",
  weight: "400",
  subsets: ["latin"],
});

const bungee = Bungee({
  variable: "--font-bungee",
  weight: "400",
  subsets: ["latin"],
});

const caveatBrush = Caveat_Brush({
  variable: "--font-caveat-brush",
  weight: "400",
  subsets: ["latin"],
});

const rubik = Rubik({
  variable: "--font-rubik",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CHIMITUR",
  description: "Guiadas y salidas por Santa Fe con el Chimi Santafesino. Reservá tu lugar online.",
  icons: { icon: "/icon.svg" },
  // Sitio en desarrollo: que los buscadores no lo indexen. Quitar en el lanzamiento (fase 5).
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#C8281C",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-AR"
      className={`${bungeeInline.variable} ${bungee.variable} ${caveatBrush.variable} ${rubik.variable}`}
    >
      <body className="min-h-dvh flex flex-col">{children}</body>
    </html>
  );
}
