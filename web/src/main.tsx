import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Google Sans (OFL), bundled so the app needs no internet for its font. One variable file per script, weights 400 to 700.
import "@fontsource-variable/google-sans/wght.css";
import "./styles.css";
// Prompt (OFL) draws Latin and Thai together. Tiny's tokens load after the base stylesheet so they win.
import "@fontsource/prompt/thai-400.css";
import "@fontsource/prompt/thai-500.css";
import "@fontsource/prompt/thai-600.css";
import "@fontsource/prompt/400.css";
import "@fontsource/prompt/500.css";
import "@fontsource/prompt/600.css";
import "./tokens.css";
import "./tiny.css";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
