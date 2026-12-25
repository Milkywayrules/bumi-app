import { brand, type Problem, type ThisConnection } from "@app/contract";
import { exitCodes, Stop } from "./stop.ts";
import { forget, keep, type Kept, kept } from "./store.ts";
import { t, words } from "./words.ts";

const why: Partial<Record<Problem["code"], keyof typeof exitCodes>> = {
  invalid: "wrongUse",
  sign_in_needed: "signInAgain",
  not_found: "notFound",
  stale: "changed",
  already_closed: "changed",
};

const notConnected = () => new Stop("signInAgain", t("notLoggedIn", { command: brand.command }));

/** Never follows to another address, because the key would go there too. */
const call = (address: string, more: RequestInit) =>
  fetch(address, { ...more, redirect: "error", signal: AbortSignal.timeout(30_000) });

/** Asks for keys with a code or with the key to renew. Null only when the server says that these are no good. */
export async function askForKeys(server: string, form: Record<string, string>) {
  const answer = await call(`${server}/api/auth/oauth2/token`, {
    method: "POST",
    body: new URLSearchParams({ client_id: "cli", ...form }),
  }).catch(() => null);
  // Never the text itself in an error, because the keys stand in it.
  const said = (await answer?.json().catch(() => null)) as Record<string, string> | null | undefined;
  if (answer && !answer.ok && said?.["error"] === "invalid_grant") return null;
  const { access_token: key, refresh_token: renewKey } = said ?? {};
  if (!answer?.ok || !key || !renewKey) throw new Stop("failed", t("offline"));
  return { key, renewKey };
}

/** The server, with the keys of this computer. */
export class Api {
  #kept: Kept;
  #home: ThisConnection["home"] | null = null;
  constructor(what: Kept) {
    this.#kept = what;
  }

  static open(): Api {
    const found = kept();
    if (!found) throw notConnected();
    return new Api(found);
  }

  get server() {
    return this.#kept.server;
  }

  async #renew(): Promise<void> {
    // Another command can have been faster, and then its keys are the good ones.
    const now = kept();
    if (now && now.connectionId === this.#kept.connectionId && now.key !== this.#kept.key) {
      this.#kept = now;
      return;
    }
    const keys = await askForKeys(this.server, {
      grant_type: "refresh_token",
      refresh_token: this.#kept.renewKey,
    });
    if (!keys) {
      if (kept()?.renewKey === this.#kept.renewKey) forget();
      throw notConnected();
    }
    this.#kept = { ...this.#kept, ...keys };
    // Meanwhile somebody can have connected again, or not at all any more.
    if (kept()?.connectionId === this.#kept.connectionId) keep(this.#kept);
  }

  /** `repeat` is for what the server does only once, however often it hears it. */
  async ask<Answer>(
    method: string,
    path: string,
    body?: unknown,
    repeat = method === "GET",
  ): Promise<Answer> {
    const once = () =>
      call(`${this.server}/api/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.#kept.key}`,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const send = async () => {
      try {
        return await once().catch((error: unknown) => {
          if (repeat) return once();
          throw error;
        });
      } catch {
        throw new Stop("failed", t("offline"));
      }
    };
    let answer = await send();
    // Twice, because the keys that another command just wrote can be old again.
    for (let i = 0; i < 2 && answer.status === 401; i++) {
      await this.#renew();
      answer = await send();
    }
    if (answer.status === 204) return undefined as Answer;
    const said = (await answer.json().catch(() => null)) as unknown;
    if (answer.ok && said !== null) return said as Answer;
    throw refusal(said as Problem | null);
  }

  me = () => this.ask<ThisConnection>("GET", "/connection");

  /** Asked once, because every command works in one home. */
  async home(): Promise<ThisConnection["home"]> {
    return (this.#home ??= (await this.me()).home);
  }
  async inHome<Answer>(method: string, path: string, body?: unknown, repeat?: boolean): Promise<Answer> {
    const { id } = await this.home();
    return this.ask<Answer>(method, `/homes/${id}${path}`, body, repeat);
  }
  /** Page after page. A home has 500 things at most. */
  async all<Item>(path: string, search: Record<string, string> = {}): Promise<Item[]> {
    const items: Item[] = [];
    let after: string | null = "";
    while (after !== null) {
      const query = new URLSearchParams({ ...search, limit: "200", ...(after && { after }) });
      const page: { items: Item[]; next: string | null } = await this.inHome("GET", `${path}?${query}`);
      items.push(...page.items);
      after = page.next;
    }
    return items;
  }
}

/** How our tool calls what the server calls differently. */
const options: Record<string, string> = {
  odometerKm: "--km",
  newDueOn: "--new-date",
  settledOn: "--on",
  happenedOn: "--on",
  amountIdr: "--amount",
  expectedIdr: "--amount",
  anchorDate: "--date",
  anchorKm: "--at-km",
  everyKm: "--every-km",
  litreMilli: "--litres",
  kwhMilli: "--kwh",
  everyN: "--every",
  everyUnit: "--every",
  note: "--note",
  title: "--title",
  reason: "--reason",
  from: "--from",
  to: "--until",
};

function refusal(said: Problem | null): Stop {
  if (!said?.code) return new Stop("failed", t("offline"));
  const fields = (said.fields ?? []).map(({ path, code }) =>
    t("invalidField", { field: options[path.split(".").at(-1)!] ?? path, problem: words(`fields.${code}`) }),
  );
  const sentence = words(`errors.${said.code}`, said.params as never);
  return new Stop(why[said.code] ?? "failed", [sentence, ...fields].join("\n"));
}
