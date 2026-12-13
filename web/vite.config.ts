import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // host: true = ascultă și pe rețea, ca alții din același Wi-Fi să deschidă http://<IP-ul laptopului>:5173.
  // API-ul trece tot prin acest proxy, deci doar portul 5173 trebuie să fie accesibil.
  server: { port: 5173, host: true, allowedHosts: [".trycloudflare.com"], proxy: { "/api": "http://localhost:3001" } },
});
