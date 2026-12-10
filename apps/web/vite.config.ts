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
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        // Split large third-party libs into their own chunks. They change far
        // less often than app code, so browsers keep them cached across deploys,
        // and the main entry chunk shrinks (faster first paint). The charts
        // bundle still loads only on routes that render a chart.
        manualChunks(id): string | undefined {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/](recharts|d3-|victory-|internmap)/.test(id)) return "charts";
          if (/[\\/]react-dom[\\/]|[\\/]react[\\/]|[\\/]scheduler[\\/]/.test(id)) return "react-vendor";
          if (id.includes("@supabase")) return "supabase";
          if (id.includes("@tanstack")) return "tanstack";
          return undefined;
        },
      },
    },
  },
});
