import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

// Plain Vite + React SPA. Build output in `dist/` is static — upload it to cPanel public_html.
// The router plugin must run before the React plugin so generated routes are transformed.
export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  server: { port: 5173, host: true },
  build: { outDir: "dist", sourcemap: false },
});
