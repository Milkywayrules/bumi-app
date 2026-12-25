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
import { Start } from "./pages/start.tsx";
import { billNames, homeThings, vehicles } from "./parts/names.ts";
import { hasRules } from "./parts/date-name.ts";
import { byDay, fromAll, overviewOfAll } from "./parts/together.ts";
import { isDay, todayIn } from "./say.ts";
import { forgetSession, type Session, session } from "./session.ts";

const root = createRootRouteWithContext()({
  component: Frame,
  beforeLoad: async ({ location }): Promise<{ session: Session | null }> => {
    // These must also work while the server cannot say who somebody is.
    const path = location.pathname.toLowerCase().replace(/\/$/, "");
    if (["/stop-email", "/pajak-kendaraan", "/contoh"].includes(path)) {
      const slow = new Promise<null>((done) => void setTimeout(done, 3000, null));
      return { session: await Promise.race([session().catch(() => null), slow]) };
    }
    return { session: await session() };
  },
});

/** Somebody can lose their home while they look at it. Then they start again with what they still have. */
async function whileAtHome<Data>(known: Session, load: () => Promise<Data>): Promise<Data> {
  try {
    return await load();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "not_found") throw error;
    forgetSession();
    if ((await session())?.home?.id === known.home?.id) throw error;
    throw redirect({ to: "/", replace: true });
  }
}

// Strangers get the first page without what only people with an account need.
const Home = lazyRouteComponent(() => import("./pages/home.tsx"), "Home");
/** Starts the tour with the page. */
const withTour = ({ tour }: Record<string, unknown>): { tour?: true | undefined } => ({
  tour: tour === true ? true : undefined,
});
const home = createRoute({
  getParentRoute: () => root,
  path: "/",
  validateSearch: withTour,
  component: function StartOrHome() {
    return home.useRouteContext().session ? <Home /> : <Start />;
  },
  loader: async ({ context: { session: known } }) => {
    if (!known) return null;
    const [overview, members, messages, notices] = await whileAtHome(known, () =>
      Promise.all([
        overviewOfAll(known),
        known.home && api.members(known.home.id),
        api.messages(),
        api.notices(),
        Home.preload?.(),
      ]),
    );
    return {
      overview,
      members: members?.items ?? [],
      unread: [...messages.items, ...notices.items].filter(({ readAt }) => readAt === null).length,
    };
  },
});
const signIn = createRoute({
  getParentRoute: () => root,
  path: "/sign-in",
  // The account of whoever comes from there is gone.
  validateSearch: ({ ended }: { ended?: unknown }) => (ended === true ? { ended } : {}),
  beforeLoad: ({ context }) => {
    if (context.session) throw redirect({ to: "/", replace: true });
  },
  component: lazyRouteComponent(() => import("./pages/sign-in.tsx"), "SignInPage"),
});
/** For everybody, also before they sign in. The secret stands behind the #, where no server sees it. */
const join = createRoute({
  getParentRoute: () => root,
  path: "/join",
  // Another invitation differs only behind the #, which alone would not load anything again.
  shouldReload: true,
  loader: {
    staleReloadMode: "blocking",
    handler: async ({ context: { session: known }, location }) => {
      if (!known) return null;
      try {
        // The secret goes with the home that the page shows, also while the next link still loads.
        const token = location.hash;
        return { ...(await api.lookAtInvitation(token)), token };
      } catch (error) {
        if (error instanceof ApiError && ["gone", "invalid"].includes(error.code)) return "gone" as const;
        throw error;
      }
    },
  },
  component: lazyRouteComponent(() => import("./pages/join.tsx"), "Join"),
});
// Before the router tidies it up, because the server signed every letter.
const openedWith = window.location.search.slice(1);
/** Where a program sends somebody who has to let it in. The server leads here, so it always opens as a new page. */
const connect = createRoute({
  getParentRoute: () => root,
  path: "/connect",
  loader: async ({ context: { session: known } }) => {
    const asked = new URLSearchParams(openedWith);
    const isAiApp = asked.get("client_id")?.startsWith("https://") && !asked.has("error");
    if (!isAiApp || !known) return { request: openedWith, isAiApp, app: null };
    try {
      return { request: openedWith, isAiApp, app: await api.lookAtProgram(openedWith) };
    } catch (error) {
      if (error instanceof ApiError && ["gone", "invalid"].includes(error.code))
        return { request: openedWith, isAiApp: false, app: null };
      throw error;
    }
  },
  component: lazyRouteComponent(() => import("./pages/connect.tsx"), "Connect"),
});
/** Where a program sends somebody who has to say yes before anything is deleted. */
const deletion = createRoute({
  getParentRoute: () => root,
  path: "/deletion/$homeId/$requestId",
  loader: async ({ context: { session: known }, params: { homeId, requestId } }) => {
    if (!known) return null;
    try {
      return await api.deletionRequest(homeId, requestId);
    } catch (error) {
      // Also for somebody who signed in with another email, so the page says that.
      if (error instanceof ApiError && ["not_found", "invalid"].includes(error.code))
        return "unknown" as const;
      throw error;
    }
  },
  component: lazyRouteComponent(() => import("./pages/deletion.tsx"), "Deletion"),
});
const stopEmail = createRoute({
  getParentRoute: () => root,
  path: "/stop-email",
  component: lazyRouteComponent(() => import("./pages/stop-email.tsx"), "StopEmail"),
});
/** For everybody. Its address is in Indonesian, because people pass it on and look for it in those words. */
const vehicleTax = createRoute({
  getParentRoute: () => root,
  path: "/pajak-kendaraan",
  component: lazyRouteComponent(() => import("./pages/vehicle-tax.tsx"), "VehicleTax"),
});

/** For everybody, like the page above. */
const example = createRoute({
  getParentRoute: () => root,
  path: "/contoh",
  validateSearch: withTour,
  component: lazyRouteComponent(() => import("./pages/example.tsx"), "Example"),
});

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
const addVehicle = createRoute({
  getParentRoute: () => inside,
  path: "/add/vehicle/$what",
  beforeLoad: ({ params }) => {
    if (!vehicles.some((one) => one === params.what)) throw notFound();
  },
  component: lazyRouteComponent(() => import("./pages/add-vehicle.tsx"), "AddVehicle"),
});
const addAtHome = createRoute({
  getParentRoute: () => inside,
  path: "/add/home/$what",
  beforeLoad: ({ params }) => {
    if (!homeThings.some((one) => one === params.what)) throw notFound();
  },
  component: lazyRouteComponent(() => import("./pages/add-at-home.tsx"), "AddAtHome"),
});
/** The same page, for what only this person sees. */
const ofWhom = ({ private: mine }: Record<string, unknown>): { private?: true | undefined } => ({
  private: mine === true ? true : undefined,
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
    const today = todayIn(known.places[0]);
    const month = deps.month ?? today.slice(0, 7);
    const from = `${month}-01`;
    const to = addDays(addInterval(from, { n: 1, unit: "month" }), -1);
    const dates = await whileAtHome(known, () => fromAll(known, (id) => api.dates(id, { from, to })));
    return { today, month, dates: dates.toSorted(byDay) };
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
    if (known.places.length === 0) return null;
    const [all, overview, dates, members] = await whileAtHome(known, () =>
      Promise.all([
        fromAll(known, (id) => api.things(id)),
        overviewOfAll(known),
        fromAll(known, (id, today) =>
          api.dates(id, { from: today, to: addDays(today, farAway), status: "open" }),
        ),
        known.home && api.members(known.home.id),
      ]),
    );
    return { all, overview: overview!, dates: dates.toSorted(byDay), members: members?.items ?? [] };
  },
  component: lazyRouteComponent(() => import("./pages/things.tsx"), "Things"),
});
const thing = createRoute({
  getParentRoute: () => inside,
  path: "/things/$thingId",
  validateSearch: ofWhom,
  loaderDeps: ({ search }) => search,
  // Another bill is another page, so no form of the bill before stays open. One that was just shared is too.
  remountDeps: ({ params, search }) => ({ ...params, ...search }),
  loader: async ({ context: { session: known }, params: { thingId }, deps }) => {
    const here = deps.private ? known.personal : known.home;
    if (!here || !isId.test(thingId)) throw notFound();
    const { id } = here;
    const today = todayIn(here);
    const open = (from: Day, to: Day) => api.dates(id, { from, to, status: "open", thingId });
    try {
      const [whole, late, coming, { needsDate }, history, members] = await Promise.all([
        api.thing(id, thingId),
        open(addDays(today, -farAway), addDays(today, -1)),
        open(today, addDays(today, farAway)),
        api.overview(id), // only it has the dates without a day
        api.entries(id, thingId),
        api.members(id),
      ]);
      const dates = [...late, ...coming, ...needsDate.filter((date) => date.thing.id === thingId)];
      // With several rules, each line of its history says which one it was.
      const done = hasRules(whole)
        ? await api.dates(id, {
            from: addDays(today, -farAway),
            to: addDays(today, farAway),
            status: "done",
            thingId,
          })
        : [];
      const titles = new Map(
        hasRules(whole) ? [...done, ...dates].map((date) => [date.id, date.schedule.title]) : [],
      );
      return { homeId: id, today, whole, dates, history, titles, members: members.items };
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
  loader: async () => {
    const [messages, notices, channels] = await Promise.all([api.messages(), api.notices(), api.channels()]);
    return { items: messages.items, notices: notices.items, channels };
  },
  component: lazyRouteComponent(() => import("./pages/reminders.tsx"), "Reminders"),
});
const settings = createRoute({
  getParentRoute: () => inside,
  path: "/settings",
  loader: async ({ context: { session: known } }) => {
    const [channels, devices, downloads, { homes: ends }, { items: programs }] = await Promise.all([
      api.channels(),
      api.devices(),
      api.downloads(),
      api.goingAway(),
      api.connections(),
    ]);
    // An owner also sees the programs of others at home, with their names.
    const isShared = ({ id }: { id: string }) =>
      programs.some(({ homeId, personId }) => homeId === id && personId !== known.me.id);
    const others = await Promise.all(
      known.homes.filter(isShared).map(async ({ id }) => (await api.members(id)).items),
    );
    return {
      channels,
      devices: devices.items,
      downloads: downloads.items,
      ends,
      programs,
      people: others.flat(),
    };
  },
  component: lazyRouteComponent(() => import("./pages/settings.tsx"), "Settings"),
});
const people = createRoute({
  getParentRoute: () => inside,
  path: "/settings/people",
  loader: async ({ context: { session: known } }) => {
    if (!known.home) throw redirect({ to: "/settings", replace: true });
    const { id, role } = known.home;
    const [members, invitations, claim] = await whileAtHome(known, () =>
      Promise.all([api.members(id), role === "owner" ? api.invitations(id) : { items: [] }, api.claim(id)]),
    );
    return { members: members.items, invitations: invitations.items, claim };
  },
  component: lazyRouteComponent(() => import("./pages/people.tsx"), "People"),
});
const newHome = createRoute({
  getParentRoute: () => inside,
  path: "/settings/new-home",
  loader: async ({ context: { session: known } }) => {
    const { home: here } = known;
    if (!here) throw redirect({ to: "/settings", replace: true });
    const items = await whileAtHome(known, () => api.things(here.id));
    return { home: here, things: items.filter(({ archivedAt }) => archivedAt === null) };
  },
  component: lazyRouteComponent(() => import("./pages/new-home.tsx"), "NewHome"),
});
const history = createRoute({
  getParentRoute: () => inside,
  path: "/settings/history",
  validateSearch: ofWhom,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { session: known }, deps }) => {
    const here = deps.private ? known.personal : known.home;
    if (!here) throw redirect({ to: "/settings", replace: true });
    const { id } = here;
    const [first, members] = await whileAtHome(known, () => Promise.all([api.history(id), api.members(id)]));
    return { home: here, first, members: members.items };
  },
  component: lazyRouteComponent(() => import("./pages/history.tsx"), "History"),
});
const bin = createRoute({
  getParentRoute: () => inside,
  path: "/settings/bin",
  validateSearch: ofWhom,
  loaderDeps: ({ search }) => search,
  loader: async ({ context: { session: known }, deps }) => {
    const here = deps.private ? known.personal : known.home;
    if (!here) throw redirect({ to: "/settings", replace: true });
    const { id } = here;
    return { home: here, items: (await whileAtHome(known, () => api.bin(id))).items };
  },
  component: lazyRouteComponent(() => import("./pages/bin.tsx"), "Bin"),
});
const logo = createRoute({
  getParentRoute: () => inside,
  path: "/settings/logo",
  component: lazyRouteComponent(() => import("./pages/logo.tsx"), "LogoPage"),
});

export const routeTree = root.addChildren([
  home,
  signIn,
  join,
  connect,
  deletion,
  stopEmail,
  vehicleTax,
  example,
  inside.addChildren([
    add,
    addOne,
    addVehicle,
    addAtHome,
    calendar,
    things,
    thing,
    reminders,
    settings,
    people,
    newHome,
    history,
    bin,
    logo,
  ]),
]);
