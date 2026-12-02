import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyAppearance, loadCachedAppearance } from "./app/appearance";
import "./styles/tokens.css";
import "./styles/globals.css";

applyAppearance(loadCachedAppearance());

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element not found");
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

