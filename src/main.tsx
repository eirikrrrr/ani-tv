import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "./index.css";
import App from "./App";
import { installAppShell } from "./appShell";
import PlayerOverlay from "./components/PlayerOverlay";
import { OVERLAY } from "./player";
import { lang } from "./i18n";
import { loadConfig, watchConfig } from "./config";
import { applyColors, storedLook } from "./theme";

installAppShell();
document.documentElement.lang = lang;

// the same bundle runs the main window and the embedded player's controls
const label = (window as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__
  ?.metadata?.currentWindow?.label;
const Root = label === OVERLAY ? PlayerOverlay : App;

const start = () => {
  if (Root === App) {
    // right colours from the first frame
    const { mode, colors } = storedLook();
    document.documentElement.dataset.theme = mode;
    applyColors(mode, colors);
    watchConfig();
  }
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <Root />
    </React.StrictMode>,
  );
};

// settings edited in the file go in before anything reads them; a language
// changed there needs the texts loaded again
if (Root === App) {
  const before = localStorage.getItem("atv.uiLang");
  loadConfig().finally(() => (localStorage.getItem("atv.uiLang") === before ? start() : location.reload()));
} else start();
