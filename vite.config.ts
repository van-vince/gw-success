import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: {
    // antd alone is ~1 MB minified; it's a cached vendor chunk, so the default 500 kB warning is just noise.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Vendor libraries go in their own chunks so the app code can change without invalidating them.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/node_modules\/(antd|@ant-design|rc-[^/]+)\//.test(id))
            return "vendor-antd";
          if (id.includes("@refinedev")) return "vendor-refine";
          if (id.includes("@supabase")) return "vendor-supabase";
          if (
            /node_modules\/(react|react-dom|react-router|scheduler)\//.test(id)
          )
            return "vendor-react";
          return undefined;
        },
      },
    },
  },
});
