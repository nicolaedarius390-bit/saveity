import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";

// Prin tunel (juriul): fiecare browser primește sesiunea lui, ca „Resetează” și restul să nu-i afecteze pe ceilalți.
if (location.hostname.endsWith(".trycloudflare.com") && !/(^|; )saveity_session=/.test(document.cookie)) {
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  document.cookie = `saveity_session=${id}; path=/; max-age=86400; SameSite=Lax; Secure`;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
