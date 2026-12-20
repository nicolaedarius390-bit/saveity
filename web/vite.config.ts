import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // .env stă în rădăcina repo-ului (lângă server); web-ul vede doar variabilele VITE_* (de ex. VITE_GA_ID)
  envDir: "..",
  // host: true = ascultă și pe rețea, ca alții din același Wi-Fi să deschidă http://<IP-ul laptopului>:5173.
  // API-ul trece tot prin acest proxy, deci doar portul 5173 trebuie să fie accesibil.
  // changeOrigin: false păstrează gazda din browser, pe care serverul o compară cu `Origin` (protecția CSRF).
  server: {
    port: 5173,
    host: true,
    allowedHosts: [".trycloudflare.com"],
    proxy: { "/api": { target: process.env.API_URL ?? "http://localhost:3001", changeOrigin: false } },
  },
});
