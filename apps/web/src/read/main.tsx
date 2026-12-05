import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { currentLang, loadStrings, StringsContext } from "../i18n";
import ReadApp from "./ReadApp";
import "../app.css";
import "./read.css";

const lang = currentLang();

void loadStrings(lang).then((strings) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <StringsContext.Provider value={strings}>
        <ReadApp lang={lang} />
      </StringsContext.Provider>
    </StrictMode>,
  );
});
