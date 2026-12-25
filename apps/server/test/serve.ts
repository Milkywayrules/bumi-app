// The whole app for the browser tests of apps/web, with everything real except the outside world:
// its own PostgreSQL, files in memory, and emails that a test reads instead of a person.
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { openPool } from "../src/db/pool.ts";
import { openDownloads } from "../src/downloads/make.ts";
import { planEverySchedule } from "../src/reminders/dates.ts";
import { openSigner } from "../src/reminders/stop-link.ts";
import { planSummaries, sendSummaries } from "../src/reminders/summaries.ts";
import { buildApp } from "./app.ts";
import { at, loginUrls, startPostgres } from "./postgres.ts";

const [publicUrl, port] = [process.argv[2]!, Number(process.argv[3])];
// One moment for the server and for every page, so that a test never depends on the day it runs.
const now = () => new Date("2027-01-13T03:00:00Z");

const { adminUrl, password, stop } = await startPostgres();
const urls = loginUrls(at(adminUrl, "template_app"), password);
const { app, files, mails, close } = buildApp(urls, publicUrl, { now });
const worker = openPool(urls.app_worker, "test worker");
const admin = openPool(at(adminUrl, "template_app"), "test admin");
const sending = {
  sendMail: async (mail: (typeof mails)[number]) => void mails.push(mail),
  mailPerDay: 1000,
  publicUrl,
  tokenFor: await openSigner(worker),
  now,
};

const downloads = openDownloads(worker, files);
const all = new Hono();
all.get("/test/mails", (c) => c.json(mails.filter(({ to }) => to === c.req.query("to"))));
all.post("/test/worker", async (c) => {
  // The worker looks once a day for each person. Another test can have run it before this one had its bill.
  await admin.query(
    "delete from app.delivery where kind = 'day' and channel_id is null and status = 'cancelled'",
  );
  await planEverySchedule(worker, now());
  await planSummaries(worker, now());
  await sendSummaries(worker, sending);
  await downloads.make();
  return c.body(null, 204);
});
/** So many days pass in one home, and nobody there opens the app. */
all.post("/test/away", async (c) => {
  const days = [c.req.query("home"), Number(c.req.query("days"))];
  await admin.query(
    `with moved as (update app.membership set joined_at = joined_at - make_interval(days => $2),
       owner_since = owner_since - make_interval(days => $2) where household_id = $1 returning person_id)
     update app.person_setting set last_active_at = last_active_at - make_interval(days => $2)
     where person_id in (select person_id from moved)`,
    days,
  );
  await admin.query(
    "update app.ownership_claim set ready_at = ready_at - make_interval(days => $2) where household_id = $1",
    days,
  );
  await worker.query("select app.finish_claims()");
  return c.body(null, 204);
});
all.all("*", (c) => app.fetch(c.req.raw, c.env));

const server = serve({ fetch: all.fetch, port, hostname: "127.0.0.1" });
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    server.close();
    void Promise.allSettled([close(), worker.end(), admin.end()]).finally(() => {
      stop();
      process.exit(0);
    });
  });
