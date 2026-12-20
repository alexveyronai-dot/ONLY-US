import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": "/src" } },
  base: "./",
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/")) return "react-vendor";
          if (id.includes("@supabase")) return "supabase-vendor";
          if (id.includes("tus-js-client")) return "uploads-vendor";
          if (id.includes("motion")) return "motion-vendor";
          if (id.includes("animejs")) return "anime-vendor";
          if (id.includes("thinking-orbs")) return "ai-vendor";
        }
      }
    }
  },
});
