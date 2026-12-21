import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/mini.css";

declare global {
  interface Window {
    __XIAOLAN_SPLASH_START?: number;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

const MIN_SPLASH_MS = 2100;
const splash = document.getElementById("boot-splash");
if (splash) {
  const startedAt = typeof window.__XIAOLAN_SPLASH_START === "number"
    ? window.__XIAOLAN_SPLASH_START
    : performance.now();
  const hideSplash = () => {
    const remaining = Math.max(0, MIN_SPLASH_MS - (performance.now() - startedAt));
    window.setTimeout(() => {
      splash.classList.add("is-leaving");
      const remove = () => splash.remove();
      splash.addEventListener("transitionend", remove, { once: true });
      window.setTimeout(remove, 560);
    }, remaining);
  };
  requestAnimationFrame(() => requestAnimationFrame(hideSplash));
}
