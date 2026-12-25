import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  addDays,
  addInterval,
  type AskedDeletion,
  brand,
  type Change,
  type Costs,
  type Day,
  daysBetween,
  type DueDate,
  type Entry,
  entryKinds,
  type Member,
  type Overview,
  scheduleModes,
  type ScheduleRule,
  type Settled,
  type Thing,
  thingKinds,
  type ThisConnection,
  templateOn,
  templates,
  type WholeThing,
} from "@app/contract";
import { Command, CommanderError, Option } from "commander";
import { Api } from "./api.ts";
import { oneDate, oneEntry, oneSchedule, oneThing, Several } from "./find.ts";
import { clean, codeOf, out, outJson, outTable, say } from "./print.ts";
import { serverFrom, signIn } from "./sign-in.ts";
import { exitCodes, Stop } from "./stop.ts";
import { forget, kept } from "./store.ts";
import { day, every, milli, whole } from "./typed.ts";
import { askedFor, longDay, money, number, t, todayAt, when, words } from "./words.ts";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
  version: string;
};

type Json = { json?: true };
type Page<Item> = { items: Item[]; next: string | null };

const headings: Record<string, string> = {
  "Usage:": t("usage"),
  "Arguments:": t("arguments"),
  "Options:": t("choices"),
  "Commands:": t("list"),
};
const oneOf = (flags: string, about: string, choices: readonly string[]) =>
  new Option(flags, about).choices([...choices]);

function build(): Command {
  const root = new Command(brand.command)
    .description(t("about"))
    .version(version, "-V, --version", t("version"))
    .helpOption("-h, --help", t("help"))
    .helpCommand(false)
    .configureHelp({ styleTitle: (title) => headings[title] ?? title })
    .exitOverride();
  const add = (name: keyof typeof abouts, argument?: "which" | "name") => {
    const command = root
      .command(name)
      .description(abouts[name])
      .helpOption("-h, --help", t("help"))
      .allowExcessArguments(false);
    return argument ? command.argument(`<${argument}>`, t(argument)) : command;
  };
  const readable = (name: keyof typeof abouts, argument?: "which" | "name") =>
    add(name, argument).option("--json", t("json"));

  add("login")
    .option("--server <address>", t("server"))
    .option("--no-browser", t("noBrowser"))
    .action(async ({ server, browser }: { server?: string; browser: boolean }) => {
      const typed = server ?? kept()?.server;
      if (!typed) throw new Stop("wrongUse", t("needsServer"));
      say(connected(await signIn(serverFrom(typed), browser)));
    });

  add("logout").action(logout);

  readable("status").action(async ({ json }: Json) => {
    const me = await Api.open().me();
    if (json) return outJson(me);
    out(connected(me));
  });

  readable("due").action(async ({ json }: Json) => {
    const overview = await Api.open().inHome<Overview>("GET", "/overview");
    if (json) return outJson(overview);
    outDue(overview);
  });

  readable("things")
    .option("--after <place>", t("after"))
    .action(async ({ json, after }: Json & { after?: string }) => {
      const page = await Api.open().inHome<Page<Thing>>("GET", `/things?${search({ limit: "200", after })}`);
      if (json) return outJson(page);
      if (page.items.length === 0) say(t("empty"));
      outTable(
        page.items.map((one) => [
          one.name,
          one.archivedAt ? `${one.kind}, ${t("archived")}` : one.kind,
          codeOf(one),
        ]),
      );
      sayMore(page);
    });

  readable("thing", "which").action(async (which: string, { json }: Json) => {
    const api = Api.open();
    const { id } = oneThing(await api.all<Thing>("/things"), which);
    const thing = await api.inHome<WholeThing>("GET", `/things/${id}`);
    if (json) return outJson(thing);
    out(`${clean(thing.name)} (${thing.kind})`);
    if (thing.note) out(clean(thing.note));
    outTable(
      thing.schedules.map((one) => [
        one.title,
        often(one.rule),
        one.expectedIdr === null ? "" : money(one.expectedIdr),
        codeOf(one),
      ]),
    );
    const last = await api.inHome<Page<Entry>>("GET", `/entries?${search({ thingId: id, limit: "10" })}`);
    if (last.items.length === 0) return;
    out(`\n${t("lastEntries")}`);
    outTable(last.items.map((one) => [...entryRow(one.content), codeOf(one)]));
  });

  readable("templates").action(({ json }: Json) => {
    if (json) return outJson(templates);
    const today = todayAt("Asia/Jakarta");
    const ids = [...new Set(templates.map(({ id }) => id))];
    outTable(
      ids.flatMap((id) => {
        const one = templateOn(id, today);
        return one ? [[id, one.kind, one.mode, often({ ...one, anchorDate: null })]] : [];
      }),
    );
  });

  readable("add", "name")
    .option("--template <id>", t("options.template"))
    .addOption(oneOf("--kind <kind>", t("options.kind"), thingKinds))
    .option("--to <which>", t("options.to"))
    .option("--title <text>", t("options.title"))
    .addOption(oneOf("--mode <mode>", t("options.mode"), scheduleModes))
    .option("--date <day>", t("options.date"), day)
    .option("--every <time>", t("options.every"), every)
    .option("--every-km <km>", t("options.everyKm"), whole)
    .option("--at-km <km>", t("options.atKm"), whole)
    .option("--amount <rupiah>", t("options.amount"), whole)
    .action(addSomething);

  readable("done", "which")
    .option("--on <day>", t("options.on"), day)
    .option("--amount <rupiah>", t("options.amount"), whole)
    .option("--part", t("options.part"))
    .option("--note <text>", t("options.note"))
    .option("--km <km>", t("options.km"), whole)
    .option("--new-date <day>", t("options.newDate"), day)
    .action(finish);

  readable("log", "which")
    .addOption(oneOf("--kind <kind>", t("options.entryKind"), entryKinds))
    .option("--on <day>", t("options.on"), day)
    .option("--amount <rupiah>", t("options.amount"), whole)
    .option("--km <km>", t("options.km"), whole)
    .option("--litres <litres>", t("options.litres"), milli)
    .option("--full", t("options.full"))
    .option("--kwh <kwh>", t("options.kwh"), milli)
    .option("--note <text>", t("options.note"))
    .action(logSomething);

  readable("request-delete", "which")
    .addOption(new Option("--schedule <which>", t("options.schedule")).conflicts("entry"))
    .option("--entry <code>", t("options.entry"))
    .option("--reason <text>", t("options.reason"))
    .action(askToDelete);

  readable("costs")
    .addOption(oneOf("--by <what>", t("options.by"), ["month", "thing"]).default("month"))
    .option("--from <day>", t("options.from"), day)
    .option("--until <day>", t("options.until"), day)
    .action(async ({ json, by, from, until }: Json & { by: string; from?: Day; until?: Day }) => {
      const api = Api.open();
      const to = until ?? todayAt((await api.home()).timeZone);
      // Without a choice the twelve months up to that day.
      const first = from ?? `${addInterval(`${to.slice(0, 7)}-01`, { n: 1, unit: "month" }, -11)}`;
      const costs = await api.inHome<Costs>("GET", `/costs?${search({ by, from: first, to })}`);
      if (json) return outJson(costs);
      if (costs.items.length === 0) say(t("empty"));
      outTable(
        costs.items.map(({ month, thing, paidIdr, unknown }) => [
          month ?? thing?.name ?? "",
          money(paidIdr),
          unknown > 0 ? t("unknown", { count: unknown }) : "",
        ]),
      );
    });

  readable("history")
    .option("--after <place>", t("after"))
    .action(async ({ json, after }: Json & { after?: string }) => {
      const api = Api.open();
      const page = await api.inHome<Page<Change>>("GET", `/history?${search({ after })}`);
      if (json) return outJson(page);
      const { timeZone } = await api.home();
      const { items: members } = await api.inHome<{ items: Member[] }>("GET", "/members");
      if (page.items.length === 0) say(t("empty"));
      outTable(page.items.map((change) => historyRow(change, members, timeZone)));
      sayMore(page);
    });
  return root;
}

const abouts = {
  login: t("commands.login"),
  logout: t("commands.logout"),
  status: t("commands.status"),
  due: t("commands.due"),
  things: t("commands.things"),
  thing: t("commands.thing"),
  templates: t("commands.templates"),
  add: t("commands.add"),
  done: t("commands.done"),
  log: t("commands.log"),
  "request-delete": t("commands.requestDelete"),
  costs: t("commands.costs"),
  history: t("commands.history"),
};

const search = (values: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(values).flatMap(([key, value]) => (value ? [[key, value]] : [])));
const sayMore = ({ next }: Page<unknown>) => {
  if (next) say(t("more", { after: next }));
};
const connected = ({ home, canWrite }: ThisConnection) =>
  t("connected", {
    home: home.personal ? t("private") : clean(home.name),
    may: t(canWrite ? "canChange" : "onlyLooks"),
  });

async function logout(): Promise<void> {
  const before = kept();
  if (!before) throw new Stop("signInAgain", t("notLoggedIn", { command: brand.command }));
  try {
    await new Api(before).ask("POST", `/connections/${before.connectionId}/off`);
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    // Whoever is out already wanted exactly that.
    if (error.code !== exitCodes.signInAgain) {
      forget();
      throw new Stop("failed", t("loggedOutHere"));
    }
  }
  forget();
  say(t("loggedOut"));
}

function outDue({ today, late, needsDate, soon, next, month, complete }: Overview): void {
  const parts: [string, DueDate[]][] = [
    [t("late"), late],
    [t("needsDay"), needsDate],
    [t("soon"), soon],
    [t("next"), next ? [next] : []],
  ];
  const filled = parts.filter(([, dates]) => dates.length > 0);
  if (late.length + needsDate.length + soon.length === 0) out(t("nothing"));
  for (const [title, dates] of filled) {
    out(`${title}:`);
    outTable(
      dates.map((date) => [
        date.day ?? "-",
        date.thing.name,
        date.schedule.title,
        when(date, today),
        money(askedFor(date)),
        codeOf(date),
      ]),
      "  ",
    );
  }
  if (!complete) say(t("cut"));
  out(`\n${t("month", { paid: money(month.paidIdr), open: money(month.openIdr) })}`);
  if (month.unknown > 0) out(t("unknown", { count: month.unknown }));
}

function often(
  rule: { mode: ScheduleRule["mode"] } & Partial<{
    everyN: number | null;
    everyUnit: string | null;
    everyKm: number | null;
    anchorDate: Day | null;
  }>,
): string {
  if (rule.mode === "once") return words("thing.rule.once");
  const { everyN, everyUnit, everyKm } = rule;
  const time =
    everyN && everyUnit
      ? rule.mode === "estimated"
        ? words("thing.rule.estimated", { count: everyN })
        : words(`thing.rule.${everyUnit as "month"}`, { count: everyN })
      : "";
  if (!everyKm) return time;
  const km = number(everyKm);
  return time ? words("thing.rule.orKm", { often: time, km }) : words("thing.rule.km", { km });
}

const entryRow = (content: Entry["content"]) => [
  content.happenedOn,
  words(`thing.kinds.${content.kind}`),
  "amountIdr" in content ? money(content.amountIdr) : "",
  "odometerKm" in content && content.odometerKm !== null ? `${number(content.odometerKm)} km` : "",
  content.note ?? "",
];

function historyRow(change: Change, members: Member[], timeZone: string): string[] {
  const nameOf = (id: string | null) =>
    members.find(({ personId }) => personId === id)?.name ?? words("history.somebody");
  const { kind, at, personId, aboutId, thing, amountIdr } = change;
  const values = {
    person: personId === null ? brand.name : nameOf(personId),
    thing: thing?.name ?? "",
    about: nameOf(aboutId),
    day: change.day ?? "",
  };
  const sentence =
    kind === "in_charge_changed" && aboutId === null
      ? words("history.nobodyInCharge", values)
      : kind === "moved" && change.day === null
        ? words("history.movedBack", values)
        : kind === "snoozed" && change.day === null
          ? words("history.snoozeEnded", values)
          : kind === "person_left" && personId === aboutId
            ? words("history.left", values)
            : words(`history.kinds.${kind}`, values);
  const time = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" });
  return [
    time.format(new Date(at)),
    sentence,
    amountIdr === null ? "" : money(amountIdr),
    change.byAi ? words("history.byAi") : "",
  ];
}

type NewThing = Json & {
  template?: string;
  kind?: Thing["kind"];
  to?: string;
  title?: string;
  mode?: ScheduleRule["mode"];
  date?: Day;
  every?: ReturnType<typeof every>;
  everyKm?: number;
  atKm?: number;
  amount?: number;
};

/** The name is that of the new thing. With `--to` it is what has to be done to a thing that is there. */
async function addSomething(name: string, asked: NewThing): Promise<void> {
  const api = Api.open();
  const { json, to, amount } = asked;
  const unused = to === undefined ? undefined : (["kind", "title"] as const).find((key) => asked[key]);
  if (unused) throw new Stop("wrongUse", t("notWithTo", { option: `--${unused}` }));
  const today = todayAt((await api.home()).timeZone);
  const template = asked.template === undefined ? undefined : templateOn(asked.template, today);
  if (asked.template !== undefined && !template)
    throw new Stop("wrongUse", t("noMatch", { which: asked.template }));
  const kind = asked.kind ?? template?.kind ?? "utility";
  const isPlain = [
    asked.mode,
    asked.date,
    asked.every,
    asked.everyKm,
    asked.atKm,
    asked.title,
    amount,
    template,
  ].every((one) => one === undefined);
  const title = to === undefined ? (asked.title ?? titleFor(kind)) : name;
  const schedule = isPlain
    ? null
    : {
        clientId: randomUUID(),
        template: template?.id ?? null,
        title,
        rule: ruleOf(asked, template),
        expectedIdr: amount ?? null,
        ...(template && { remindDays: template.remindDays, thenWeekly: template.thenWeekly }),
      };
  if (schedule && title === null) throw new Stop("wrongUse", t("needsTitle"));
  if (to !== undefined) {
    if (!schedule) throw new Stop("wrongUse", t("needsDate"));
    const { id, name: thing } = oneThing(await api.all<Thing>("/things"), to);
    const saved = await api.inHome("POST", `/things/${id}/schedules`, schedule, true);
    if (json) return outJson(saved);
    return say(t("added", { thing: `${clean(thing)}, ${clean(name)}` }));
  }
  const saved = await api.inHome<WholeThing>(
    "POST",
    "/things",
    {
      clientId: randomUUID(),
      kind,
      template: template?.id ?? null,
      name,
      schedules: schedule ? [schedule] : [],
    },
    true,
  );
  if (json) return outJson(saved);
  say(t("added", { thing: clean(saved.name) }));
}

/** A vehicle or an appliance has several things to do, so its name alone does not say which one. */
const whatIs = ({ thing: { kind, name }, schedule }: DueDate) =>
  clean(titleFor(kind) === null ? `${name}, ${schedule.title}` : name);

/** A bill says enough with its name. On a vehicle or an appliance several things have to be done. */
const titleFor = (kind: Thing["kind"]) =>
  kind === "vehicle" || kind === "appliance" ? null : words("add.billTitle.once");

function ruleOf(asked: NewThing, template: ReturnType<typeof templateOn>) {
  const countsKm = asked.everyKm !== undefined || asked.atKm !== undefined;
  const mode =
    asked.mode ??
    template?.mode ??
    // Kilometres count from the last time, and nothing else can.
    (countsKm ? "from_completion" : asked.every ? "fixed" : "once");
  // What would be left out quietly makes another schedule than the one that was typed.
  if (mode === "once" && asked.every)
    throw new Stop("wrongUse", t("notForMode", { option: "--every", mode }));
  if (mode !== "from_completion" && countsKm)
    throw new Stop(
      "wrongUse",
      t("notForMode", { option: asked.everyKm === undefined ? "--at-km" : "--every-km", mode }),
    );
  if (asked.date === undefined) throw new Stop("wrongUse", t("needsDate"));
  if (mode === "once") return { mode, anchorDate: asked.date };
  const time = asked.every ?? {
    everyN: template?.everyN ?? null,
    everyUnit: template?.everyUnit ?? null,
  };
  if (mode !== "from_completion" && template?.everyKm) say(t("onlyTime"));
  if (mode !== "from_completion") return { mode, anchorDate: asked.date, ...time };
  // Without the last kilometres nobody can count them, so then only the time counts.
  const everyKm = asked.everyKm ?? (asked.atKm === undefined ? null : (template?.everyKm ?? null));
  if (template?.everyKm && everyKm === null) say(t("onlyTime"));
  return { mode, anchorDate: asked.date, ...time, everyKm, anchorKm: asked.atKm ?? null };
}

type Finished = Json & {
  on?: Day;
  amount?: number;
  part?: true;
  note?: string;
  km?: number;
  newDate?: Day;
};
async function finish(which: string, { json, on, amount, part, note, km, newDate }: Finished): Promise<void> {
  if (amount === undefined && (part || note !== undefined))
    throw new Stop("wrongUse", t("needsAmount", { option: part ? "--part" : "--note" }));
  const api = Api.open();
  const today = todayAt((await api.home()).timeZone);
  // A bill can be years late, and one of next year can be paid today.
  const [from, to] = [addDays(today, -20 * 366), addDays(today, 20 * 366)];
  const overview = await api.inHome<Overview>("GET", "/overview");
  const open = await api.all<DueDate>("/occurrences", { from, to, status: "open" });
  const dates = [...open, ...overview.needsDate.filter(({ day: one }) => one === null)];
  const { date, byCode } = oneDate(dates, await api.all<Thing>("/things"), which);
  // Closing it would only hide that its day is still missing.
  if (date.day === null) throw new Stop("wrongUse", t("noDayYet", { thing: clean(date.thing.name) }));
  if (!byCode && date.day > today) {
    // Somebody at home was faster, or the same command runs again. Then this would pay the next one.
    const before = await api.all<DueDate>("/occurrences", {
      from,
      to,
      status: "done",
      thingId: date.thing.id,
    });
    const justNow = before.find(({ schedule: { id }, settledOn, day: last }) => {
      if (id !== date.schedule.id || settledOn === null) return false;
      // Weekly work comes back soon, and a guessed day is often too late. Only the same day is then the same.
      const gap = last === null ? 28 : daysBetween(last, date.day!);
      const most = date.schedule.mode === "estimated" ? 0 : Math.min(14, Math.floor(gap / 2));
      return settledOn >= addDays(on ?? today, -most);
    });
    if (justNow)
      throw new Stop(
        "wrongUse",
        t("justDone", { thing: whatIs(date), day: longDay(date.day), code: codeOf(date) }),
      );
  }
  const done = await api.inHome<Settled>(
    "POST",
    `/occurrences/${date.id}/done`,
    {
      clientId: randomUUID(),
      version: date.version,
      settledOn: on ?? today,
      ...(amount !== undefined && {
        payment: { amountIdr: amount, paidBy: null, note: note ?? null, partial: part ?? false },
      }),
      ...(km !== undefined && { odometerKm: km }),
      ...(newDate !== undefined && { newDueOn: newDate }),
    },
    true,
  );
  if (json) return outJson(done);
  const thing = t("ofDay", { thing: whatIs(done.date), day: longDay(date.day) });
  if (done.date.status === "open") return say(t("donePart", { thing }));
  if (!done.next) return say(t("done", { thing }));
  say(done.next.day ? t("doneNext", { thing, day: longDay(done.next.day) }) : t("doneAsks", { thing }));
}

type Logged = Json & {
  kind?: (typeof entryKinds)[number];
  on?: Day;
  amount?: number;
  km?: number;
  litres?: number;
  full?: true;
  kwh?: number;
  note?: string;
};
async function logSomething(which: string, { json, on, note, ...more }: Logged): Promise<void> {
  const names = {
    amount: "amountIdr",
    km: "odometerKm",
    litres: "litreMilli",
    full: "fullTank",
    kwh: "kwhMilli",
  } as const;
  const { kind: typed, ...values } = more;
  const given = Object.entries(values) as [keyof typeof names, unknown][];
  const kind = typed ?? (given.length === 0 && note !== undefined ? "note" : "payment");
  const fits: Record<typeof kind, readonly (keyof typeof names)[]> = {
    payment: ["amount", "kwh"],
    fuel: ["amount", "litres", "full", "km"],
    service: ["amount", "km"],
    odometer: ["km"],
    note: [],
  };
  const wrong = given.find(([key]) => !fits[kind].includes(key));
  if (wrong) throw new Stop("wrongUse", t("notForLog", { option: `--${wrong[0]}`, kind }));
  if (kind === "payment" && given.length === 0)
    throw new Stop("wrongUse", t("needsAmount", { option: "log" }));
  const api = Api.open();
  const today = todayAt((await api.home()).timeZone);
  if (on !== undefined && on > today) throw new Stop("wrongUse", t("notInFuture"));
  const thing = oneThing(await api.all<Thing>("/things"), which);
  const content = {
    kind,
    happenedOn: on ?? today,
    ...(note !== undefined && { note }),
    ...Object.fromEntries(given.map(([key, value]) => [names[key], value])),
  };
  const saved = await api.inHome(
    "POST",
    "/entries",
    { clientId: randomUUID(), thingId: thing.id, content },
    true,
  );
  if (json) return outJson(saved);
  say(t("logged", { thing: clean(thing.name) }));
}

type ToDelete = Json & { schedule?: string; entry?: string; reason?: string };
/** Deletes nothing. The link leads to the page where the person decides. */
async function askToDelete(which: string, { json, schedule, entry, reason }: ToDelete): Promise<void> {
  const api = Api.open();
  const thing = oneThing(await api.all<Thing>("/things"), which);
  let target: { type: string; id: string; version: number } = { ...thing, type: "things" };
  if (schedule !== undefined) {
    const { schedules } = await api.inHome<WholeThing>("GET", `/things/${thing.id}`);
    target = { ...oneSchedule(schedules, schedule), type: "schedules" };
  }
  if (entry !== undefined)
    target = {
      ...oneEntry(await api.all<Entry>("/entries", { thingId: thing.id }), entry),
      type: "entries",
    };
  const { type, id, version: seen } = target;
  const asked = await api.inHome<AskedDeletion>(
    "POST",
    "/deletion-requests",
    { clientId: randomUUID(), targets: [{ type, id, version: seen }], ...(reason && { reason }) },
    true,
  );
  if (json) return outJson(asked);
  say(t("notDeletedYet"));
  out(asked.url);
}

/** Runs one command and returns its exit code. Results go to stdout, everything else to stderr. */
export async function program(typed: string[]): Promise<number> {
  try {
    await build().parseAsync(typed, { from: "user" });
    return exitCodes.fine;
  } catch (error) {
    // Commander has already said what was wrong. It also ends this way after --help and --version.
    if (error instanceof CommanderError) return error.exitCode === 0 ? exitCodes.fine : exitCodes.wrongUse;
    if (!(error instanceof Stop)) throw error;
    say(error.message);
    if (error instanceof Several) for (const row of error.rows) say(`  ${row.map(clean).join("  ")}`);
    return error.code;
  }
}
