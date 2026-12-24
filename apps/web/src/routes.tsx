import { createRootRoute, createRoute } from "@tanstack/react-router";
import { Frame } from "./frame.tsx";
import { Start } from "./pages/start.tsx";

const root = createRootRoute({ component: Frame });
const start = createRoute({ getParentRoute: () => root, path: "/", component: Start });

export const routeTree = root.addChildren([start]);
