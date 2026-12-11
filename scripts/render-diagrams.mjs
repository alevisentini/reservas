// Dibuja cada docs/diagramas/*.mmd (Mermaid) como un .svg al lado.
// Uso: npm run docs:diagrams
//
// GitHub no siempre dibuja los bloques ```mermaid ("svg element not in render tree"),
// así que los documentos muestran el .svg ya dibujado. Al cambiar un .mmd, correr esto y
// commitear los dos archivos.
//
// Usa el Chromium de Playwright (ya instalado para los tests e2e) y Mermaid desde su CDN,
// con la versión fija: no agrega dependencias al proyecto.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const MERMAID = "https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.esm.min.mjs";
const DIR = "docs/diagramas";

const files = readdirSync(DIR).filter((f) => f.endsWith(".mmd"));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html><body><script type="module">
    import mermaid from ${JSON.stringify(MERMAID)};
    // Etiquetas como texto SVG (sin HTML adentro): así el .svg se ve también como imagen.
    mermaid.initialize({ startOnLoad: false, htmlLabels: false, er: { useMaxWidth: false } });
    window.renderDiagram = async (code) => {
      const { svg } = await mermaid.render("d" + Date.now(), code);
      // Fondo blanco: el SVG es transparente y con el tema oscuro de GitHub no se leería.
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const root = doc.documentElement;
      const [x, y, w, h] = root.getAttribute("viewBox").split(/[\\s,]+/);
      const bg = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
      Object.entries({ x, y, width: w, height: h, fill: "#ffffff" }).forEach(([k, v]) => bg.setAttribute(k, v));
      root.insertBefore(bg, root.firstChild);
      return new XMLSerializer().serializeToString(doc);
    };
  </script></body></html>`);
  await page.waitForFunction(() => typeof window.renderDiagram === "function", null, { timeout: 30000 });

  for (const file of files) {
    const code = readFileSync(join(DIR, file), "utf8");
    const svg = await page.evaluate((c) => window.renderDiagram(c), code);
    const out = join(DIR, file.replace(/\.mmd$/, ".svg"));
    writeFileSync(out, svg + "\n");
    console.log(`${out} listo`);
  }
} finally {
  await browser.close();
}
