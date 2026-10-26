import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    // Exported QA evidence must not reload active pages during workflow tests.
    watch: { ignored: ["**/docs/product-design/evidence/**"] },
    allowedHosts: ["demo.quanthub.online"],
    proxy: { "/api": process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:8000" },
  },
});
