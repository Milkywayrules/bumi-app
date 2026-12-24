import { addDays, addInterval, type Day } from "@app/contract";
import {
  createRootRouteWithContext,
  createRoute,
  lazyRouteComponent,
  notFound,
  redirect,
} from "@tanstack/react-router";
import { api, ApiError } from "./api.ts";
import { Frame } from "./frame.tsx";
import { Home } from "./pages/home.tsx";
import { StopEmail } from "./pages/stop-email.tsx";
import { billNames } from "./parts/choose-bill.tsx";
import { todayIn } from "./say.ts";
import { type Session, session } from "./session.ts";

const root = createRootRouteWithContext()({
  component: Frame,
  beforeLoad: async ({ location }): Promise<{ session: Session | null }> => {
    // The link in an email must also work while the server cannot say who somebody is.
    if (location.pathname === "/stop-email") return { session: await session().catch(() => null) };
    return { session: await session() };
  },
});

const home = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: Home,
  loader: async ({ context: { session: known } }) => {
    if (!known?.home) return null;
    const [overview, messages] = await Promise.all([api.overview(known.home.id), api.messages()]);
    return { overview, unread: messages.items.filter(({ readAt }) => readAt === null).length };
  },
});
const signIn = createRoute({
  getParentRoute: () => root,
  path: "/sign-in",
  beforeLoad: ({ context }) => {
    if (context.session) throw redirect({ to: "/", replace: true });
  },
  component: lazyRouteComponent(() => import("./pages/sign-in.tsx"), "SignIn"),
});
const stopEmail = createRoute({ getParentRoute: () => root, path: "/stop-email", component: StopEmail });

/** Everything below needs somebody who is signed in. */
const inside = createRoute({
  getParentRoute: () => root,
  id: "inside",
  beforeLoad: ({ context }) => {
    if (!context.session) throw redirect({ to: "/sign-in", replace: true });
    return { session: context.session };
  },
});

// What is wrong gets the value undefined, because the router keeps what an answer here leaves out.
const onDay = ({ on }: Record<string, unknown>): { on?: Day | undefined } => ({
  on: isDay(on) ? on : undefined,
});
const add = createRoute({
  getParentRoute: () => inside,
  path: "/add",
  validateSearch: onDay,
  component: lazyRouteComponent(() => import("./pages/add.tsx"), "Add"),
});
const addOne = createRoute({
  getParentRoute: () => inside,
  path: "/add/$what",
  validateSearch: onDay,
  beforeLoad: ({ params }) => {
    if (!billNames.some((one) => one === params.what)) throw notFound();
  },
  component: lazyRouteComponent(() => import("./pages/add-one.tsx"), "AddOne"),
});
const calendar = createRoute({
  getParentRoute: () => inside,
  path: "/calendar",
  validateSearch: ({
    month,
    day,
  }: Record<string, unknown>): { month?: string | undefined; day?: Day | undefined } => {
    if (isDay(day)) return { month: day.slice(0, 7), day };
    return { month: isDay(`${String(month)}-01`) ? String(month) : undefined, day: undefined };
  },
  loaderDeps: ({ search: { month } }) => ({ month }),
  loader: async ({ context: { session: known }, deps }) => {
    const today = todayIn(known.home);
    const month = deps.month ?? today.slice(0, 7);
    const from = `${month}-01`;
    const to = addDays(addInterval(from, { n: 1, unit: "month" }), -1);
    return { today, month, dates: known.home ? await api.dates(known.home.id, { from, to }) : [] };
  },
  component: lazyRouteComponent(() => import("./pages/calendar.tsx"), "Calendar"),
});
// Longer than anybody plans or forgets. The form asks again from eleven years on.
const farAway = 20 * 366;
const isId = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

const things = createRoute({
  getParentRoute: () => inside,
  path: "/things",
  loader: async ({ context: { session: known } }) => {
    if (!known.home) return null;
    const { id } = known.home;
    const today = todayIn(known.home);
    const [all, overview, dates] = await Promise.all([
      api.things(id),
      api.overview(id),
      api.dates(id, { from: today, to: addDays(today, 399), status: "open" }),
    ]);
    // A tax of next year or a date years ahead. There are few of them, so each is asked for by itself.
    const isThere = new Set([...overview.late, ...overview.needsDate, ...dates].map((date) => date.thing.id));
    const far = all.filter((one) => one.archivedAt === null && !isThere.has(one.id));
    const later = await Promise.all(
      far.map((one) =>
        api.dates(id, { from: today, to: addDays(today, farAway), status: "open", thingId: one.id }),
      ),
    );
    return { all, overview, dates: [...dates, ...later.flat()] };
  },
  component: lazyRouteComponent(() => import("./pages/things.tsx"), "Things"),
});
const thing = createRoute({
  getParentRoute: () => inside,
  path: "/things/$thingId",
  loader: async ({ context: { session: known }, params: { thingId } }) => {
    if (!known.home || !isId.test(thingId)) throw notFound();
    const { id } = known.home;
    const today = todayIn(known.home);
    const open = (from: Day, to: Day) => api.dates(id, { from, to, status: "open", thingId });
    try {
      const [whole, late, coming, history] = await Promise.all([
        api.thing(id, thingId),
        open(addDays(today, -farAway), addDays(today, -1)),
        open(today, addDays(today, farAway)),
        api.entries(id, thingId),
      ]);
      return { today, whole, dates: [...late, ...coming], history };
    } catch (error) {
      if (error instanceof ApiError && error.code === "not_found") throw notFound();
      throw error;
    }
  },
  component: lazyRouteComponent(() => import("./pages/thing.tsx"), "ThingPage"),
});
const reminders = createRoute({
  getParentRoute: () => inside,
  path: "/reminders",
  loader: () => api.messages(),
  component: lazyRouteComponent(() => import("./pages/reminders.tsx"), "Reminders"),
});
const settings = createRoute({
  getParentRoute: () => inside,
  path: "/settings",
  loader: async () => {
    const [channels, devices] = await Promise.all([api.channels(), api.devices()]);
    return { channels: channels.items, devices: devices.items };
  },
  component: lazyRouteComponent(() => import("./pages/settings.tsx"), "Settings"),
});
const logo = createRoute({
  getParentRoute: () => inside,
  path: "/settings/logo",
  component: lazyRouteComponent(() => import("./pages/logo.tsx"), "LogoPage"),
});

/** Somebody can type anything into an address, and no part of the page expects an impossible day. */
function isDay(value: unknown): value is Day {
  if (typeof value !== "string" || !/^2[01]\d\d-\d\d-\d\d$/.test(value)) return false;
  try {
    return addDays(value, 0) === value;
  } catch {
    return false;
  }
}

export const routeTree = root.addChildren([
  home,
  signIn,
  stopEmail,
  inside.addChildren([add, addOne, calendar, things, thing, reminders, settings, logo]),
]);
