import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { PWA_ICON_SPECS, renderPwaIconPng } from "./scripts/pwaIcons";

function pwaIconsPlugin(): Plugin {
  const cache = new Map<string, Buffer>();
  const getIcon = (path: string, size: number): Buffer => {
    let buf = cache.get(path);
    if (!buf) {
      buf = renderPwaIconPng(size);
      cache.set(path, buf);
    }
    return buf;
  };

  return {
    name: "pi-factory-pwa-icons",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = req.url?.split("?")[0];
        const spec = PWA_ICON_SPECS.find((item) => item.path === reqPath);
        if (!spec) {
          next();
          return;
        }
        const png = getIcon(spec.path, spec.size);
        res.setHeader("Content-Type", "image/png");
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.end(png);
      });
    },
    generateBundle() {
      for (const spec of PWA_ICON_SPECS) {
        this.emitFile({
          type: "asset",
          fileName: spec.fileName,
          source: getIcon(spec.path, spec.size),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pwaIconsPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: process.env.PI_FACTORY_HTTP_URL ?? "http://127.0.0.1:4310",
        ws: true,
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./test/setup.ts"],
  },
});
