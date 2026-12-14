import { defineConfig, devices } from "@playwright/test";

// Smoke tests e2e de los flujos principales (docs/flujos.md). Corren SOLO contra Supabase local:
// tests/e2e/global-setup.ts lo verifica antes de empezar. Comando: npm run test:e2e
const PORT = 3000;
// localhost y no 127.0.0.1: en desarrollo, Next solo entrega su JavaScript al host con el que
// arrancó (allowedDevOrigins); con 127.0.0.1 la página no se hidrata y los botones no responden.
const BASE_URL = `http://localhost:${PORT}`;

// Si la PC sale por un proxy (http_proxy), las direcciones locales tienen que quedar afuera:
// si no, Playwright le pregunta al proxy por el servidor local y cree que no está levantado.
const LOCAL_HOSTS = "localhost,127.0.0.1,::1";
for (const name of ["NO_PROXY", "no_proxy"]) {
  const current = process.env[name] ?? process.env.NO_PROXY ?? process.env.no_proxy ?? "";
  process.env[name] = current ? `${current},${LOCAL_HOSTS}` : LOCAL_HOSTS;
}

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  // El servidor de desarrollo compila cada página la primera vez: en serie es más estable.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    locale: "es-AR",
    timezoneId: "America/Argentina/Buenos_Aires",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    // Primero celular: la mayoría entra desde Instagram en el teléfono.
    {
      name: "celular",
      dependencies: ["setup"],
      testMatch: /\.spec\.ts/,
      use: { ...devices["Pixel 7"], storageState: "tests/e2e/.auth/state.json" },
    },
    // iPhone: motor de Safari (WebKit), el que usan todos los navegadores de iOS. Es una emulación
    // en la PC; no reemplaza probar alguna vez en un iPhone real.
    {
      name: "iphone",
      dependencies: ["setup"],
      testMatch: /\.spec\.ts/,
      use: { ...devices["iPhone 13"], storageState: "tests/e2e/.auth/state.json" },
    },
    {
      name: "escritorio",
      dependencies: ["setup"],
      testMatch: /\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], storageState: "tests/e2e/.auth/state.json" },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: BASE_URL,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
