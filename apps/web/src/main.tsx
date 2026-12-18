import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { wireHeader } from "./header-wire";
import { wireNativeApp } from "./native-app";
import { keepCopy } from "./snapshot";
import { currentLang, loadStrings, StringsContext } from "./i18n";
import "./paper.css";
import "./site.css";
import "./app.css";
import "./pages.css";

wireHeader();
wireNativeApp();
const lang = currentLang();

const root = document.getElementById("root")!;
// At rest: waiting for a picture, nothing being read, no message.
keepCopy(root, "home", lang, () => !!root.querySelector(".hero") && !root.querySelector(".dropzone-busy, .dropzone-active, .noboard"));

void loadStrings(lang).then((strings) => {
  const app = (
    <StrictMode>
      <StringsContext.Provider value={strings}>
        <App lang={lang} />
      </StringsContext.Provider>
    </StrictMode>
  );
  // Over a kept copy (snapshot.ts) the app's first drawing replaces it in one step, the same page drawn live.
  createRoot(root).render(app);
});
