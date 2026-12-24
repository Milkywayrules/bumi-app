import { createRootRoute, createRoute } from "@tanstack/react-router";
import { Frame } from "./frame.tsx";
import { Start } from "./pages/start.tsx";
import { StopEmail } from "./pages/stop-email.tsx";

const root = createRootRoute({ component: Frame });
const start = createRoute({ getParentRoute: () => root, path: "/", component: Start });
const stopEmail = createRoute({ getParentRoute: () => root, path: "/stop-email", component: StopEmail });

export const routeTree = root.addChildren([start, stopEmail]);
