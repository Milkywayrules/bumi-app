import "@app/ui/styles.css";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { LanguageProvider } from "./language.tsx";
import { Failed } from "./pages/failed.tsx";
import { Loading } from "./pages/loading.tsx";
import { NotFound } from "./pages/not-found.tsx";
import { routeTree } from "./routes.tsx";
import { onAccountChange, refreshSession } from "./session.ts";

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFound,
  defaultErrorComponent: Failed,
  defaultPendingComponent: Loading,
  scrollRestoration: true,
  // What somebody saw stays nowhere, or the next person on this phone would see it for a moment.
  defaultGcTime: 0,
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// A phone keeps a page open for days, and somebody else at home can have paid meanwhile.
let looked = Date.now();
const formIsOpen = () => document.querySelector("[role=dialog]:not([data-message])") !== null;
async function lookAgain() {
  if (document.visibilityState !== "visible" || Date.now() - looked < 60_000) return;
  // A form keeps what somebody typed and the values that it started from. When it closes, the next look counts.
  if (formIsOpen()) return;
  // Without a connection the old page stays. A slow answer can also find a form that was opened meanwhile.
  if (!(await refreshSession()) || formIsOpen()) return;
  looked = Date.now();
  await router.invalidate();
}
addEventListener("visibilitychange", () => void lookAgain());
addEventListener("online", () => void lookAgain());
// From the start, because this page can still show the bills of the person before.
onAccountChange(() => location.reload());

createRoot(document.querySelector("#root")!).render(
  <StrictMode>
    <LanguageProvider>
      <RouterProvider router={router} />
    </LanguageProvider>
  </StrictMode>,
);
