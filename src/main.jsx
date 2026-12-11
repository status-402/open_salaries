import React from "react";
import { createRoot } from "react-dom/client";
import "@telefonica/mistica/css/mistica.css";
import { ThemeContextProvider, getTelefonicaSkin, skinVars } from "@telefonica/mistica";

import { App } from "./App.jsx";
import "./styles.css";

const misticaTheme = {
  skin: getTelefonicaSkin(),
  colorScheme: "dark",
  i18n: { locale: "es-ES", phoneNumberFormattingRegionCode: "ES" },
};

function GlobalStyles() {
  return (
    <style>{`
      body {
        font-family: 'Telefonica Sans', 'Movistar Sans', Helvetica, Arial, sans-serif;
        background: ${skinVars.colors.background};
      }
    `}</style>
  );
}

createRoot(document.getElementById("root")).render(
  <ThemeContextProvider theme={misticaTheme}>
    <GlobalStyles />
    <App />
  </ThemeContextProvider>,
);
