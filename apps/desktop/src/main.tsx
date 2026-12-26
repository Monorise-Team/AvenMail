import { MailApp } from "@aven/mail-ui";
import { productThemes, ThemeProvider } from "@monorise-team/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { client } from "./client";
import { session, signIn } from "./session";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme={productThemes.avenmail}>
      <MailApp client={client} platform="desktop" signIn={signIn} signOut={session.signOut} />
    </ThemeProvider>
  </StrictMode>,
);
