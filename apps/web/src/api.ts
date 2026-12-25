import { telegramText } from "@app/contract";
import type {
  allowProgram,
  AskingApp,
  backToProgram,
  BinItem,
  Change,
  Channel,
  ChannelList,
  connectPush,
  Connection,
  DeletionRequest,
  Device,
  Download,
  DueDate,
  Entry,
  ErrorCode,
  File as Proof,
  ClaimState,
  GoingAway,
  homeClosing,
  HomesOfPerson,
  Home,
  Invitation,
  InvitedTo,
  Me,
  Member,
  Message,
  Notice,
  Overview,
  Problem,
  Schedule,
  Thing,
  WholeThing,
  addHome,
  addEntry,
  addSchedule,
  addThing,
  changeDate,
  changeHome,
  changeMe,
  changeMember,
  changeSchedule,
  changeThing,
  copyHome,
  copyThing,
  downloadLink,
  markDone,
  newInvitation,
  openPrivateSpace,
  placeOfThing,
  settled,
  shareThing,
  signIn,
  skipDate,
  telegramLink,
} from "@app/contract";

// The only place that knows the addresses of the server. The types come from the schemas of the contract,
// and the schemas themselves stay on the server, because they would be a third of our script.

/** What went wrong, as a code that has a sentence in the messages. */
export class ApiError extends Error {
  override name = "ApiError";
  code: ErrorCode | "offline";
  fields: NonNullable<Problem["fields"]>;
  constructor(code: ErrorCode | "offline", fields: Problem["fields"] = []) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

type Ask = { method?: string; body?: BodyInit; headers?: Record<string, string>; signal?: AbortSignal };

let last: string | null = null;
/** What the newest answer changed, for `undo`. Null when nothing is different. Ask for it right after. */
export const lastChange = () => last;

async function ask<Answer>(path: string, how: Ask = {}): Promise<Answer> {
  // A connection that hangs for a minute will not come back, and the person should be able to try again.
  const signal = AbortSignal.timeout(60_000);
  const answer = await fetch(`/api/v1${path}`, { signal, cache: "no-store", ...how }).catch(() => null);
  if (!answer) throw new ApiError("offline");
  if (how.method) last = answer.headers.get("Change-Id");
  if (answer.status === 204) return undefined as Answer;
  // While the server starts, the proxy answers in its place, and that is no JSON.
  const body = await answer.json().catch(() => null);
  if (answer.ok && body !== null) return body as Answer;
  throw new ApiError((body as Problem | null)?.code ?? "not_ready", (body as Problem | null)?.fields);
}

const send = <Answer>(method: string, path: string, body?: unknown) =>
  ask<Answer>(path, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
  });
const search = (values: Record<string, string | undefined>) =>
  new URLSearchParams(
    Object.entries(values).filter((pair): pair is [string, string] => pair[1] !== undefined),
  );

type List<Item> = { items: Item[] };
type Page<Item> = List<Item> & { next: string | null };
/** What a schema of the contract reads, and what it gives back. */
type Input<Schema extends { _zod: { input: unknown } }> = Schema["_zod"]["input"];
type Output<Schema extends { _zod: { output: unknown } }> = Schema["_zod"]["output"];

/** The lists show two homes together, so each row knows where it lives. */
export type Placed<Item> = Item & { homeId: string };
const placed =
  (homeId: string) =>
  <Item>(item: Item): Placed<Item> => ({ ...item, homeId });

export const api = {
  askCode: (email: string, locale: string) => send<void>("POST", "/sign-in/code", { email, locale }),
  signIn: (body: Input<typeof signIn>) => send<void>("POST", "/sign-in", body),
  goingAway: () => ask<GoingAway>("/me/delete"),
  deleteMe: () => send<void>("POST", "/me/delete"),
  signOut: () => send<void>("POST", "/sign-out"),
  devices: () => ask<List<Device>>("/devices"),
  signOutDevice: (id: string) => send<void>("POST", `/devices/${id}/off`),
  signOutAll: () => send<void>("POST", "/devices/all-off"),

  connections: () => ask<List<Connection>>("/connections"),
  lookAtProgram: (request: string) => send<AskingApp>("POST", "/connections/look", { request }),
  allowProgram: (body: Input<typeof allowProgram>) =>
    send<Output<typeof backToProgram>>("POST", "/connections", body),
  refuseProgram: (request: string) =>
    send<Output<typeof backToProgram>>("POST", "/connections/refuse", { request }),
  switchOffProgram: (id: string) => send<void>("POST", `/connections/${id}/off`),

  me: () => ask<Me>("/me"),
  changeMe: (body: Input<typeof changeMe>) => send<Me>("PATCH", "/me", body),
  askCodeAgain: () => send<void>("POST", "/me/code"),
  proveAgain: (code: string) => send<void>("POST", "/me/prove", { code }),
  notices: () => ask<List<Notice>>("/notices"),
  messages: () => ask<Page<Message>>("/messages?limit=30"),
  readMessage: (id: string) => send<void>("POST", `/messages/${id}/read`),
  channels: () => ask<ChannelList>("/channels"),
  linkTelegram: () =>
    send<Output<typeof telegramLink>>("POST", "/channels/telegram-link", { agreed: telegramText }),
  connectPush: (body: Input<typeof connectPush>) => send<Channel>("POST", "/channels", body),
  testChannel: (id: string) => send<void>("POST", `/channels/${id}/test`),
  disconnect: (id: string) => send<void>("POST", `/channels/${id}/disconnect`),
  changeChannel: (id: string, on: boolean) => send<Channel>("PATCH", `/channels/${id}`, { on }),
  stopEmails: (token: string) => send<void>("POST", `/mail/unsubscribe?${search({ token })}`),

  downloads: () => ask<List<Download>>("/downloads"),
  askDownload: (home: string) => send<Download>("POST", `/homes/${home}/downloads`),
  linkOfDownload: (id: string) => ask<Output<typeof downloadLink>>(`/downloads/${id}/link`),

  homes: () => ask<HomesOfPerson>("/homes"),
  addHome: (body: Input<typeof addHome>) => send<Home>("POST", "/homes", body),
  changeHome: (home: string, body: Input<typeof changeHome>) => send<Home>("PATCH", `/homes/${home}`, body),
  copyHome: (home: string, body: Input<typeof copyHome>) => send<Home>("POST", `/homes/${home}/copy`, body),
  closeHome: (home: string, atOnce: boolean) =>
    send<Output<typeof homeClosing>>("POST", `/homes/${home}/close`, { atOnce }),
  reopenHome: (home: string) => send<void>("POST", `/homes/${home}/reopen`),
  claim: (home: string) => ask<ClaimState>(`/homes/${home}/claim`),
  claimHome: (home: string) => send<ClaimState>("POST", `/homes/${home}/claim`),
  cancelClaim: (home: string) => send<ClaimState>("POST", `/homes/${home}/claim/cancel`),
  takeHomeBack: (home: string) => send<ClaimState>("POST", `/homes/${home}/claim/take-back`),
  members: (home: string) => ask<List<Member>>(`/homes/${home}/members`),
  changeMember: (home: string, person: string, body: Input<typeof changeMember>) =>
    send<void>("PATCH", `/homes/${home}/members/${person}`, body),
  approveMember: (home: string, person: string) =>
    send<void>("POST", `/homes/${home}/members/${person}/approve`),
  /** Also for somebody who still waits, and for an owner who shows somebody the door. */
  leaveHome: (home: string, person: string) => send<void>("POST", `/homes/${home}/members/${person}/leave`),
  invitations: (home: string) => ask<List<Invitation>>(`/homes/${home}/invitations`),
  invite: (home: string) => send<Output<typeof newInvitation>>("POST", `/homes/${home}/invitations`),
  revokeInvitation: (home: string, id: string) =>
    send<void>("POST", `/homes/${home}/invitations/${id}/revoke`),
  lookAtInvitation: (token: string) => send<InvitedTo>("POST", "/invitations/look", { token }),
  acceptInvitation: (token: string) => send<InvitedTo>("POST", "/invitations/accept", { token }),
  openPrivateSpace: (body: Input<typeof openPrivateSpace>) => send<Home>("POST", "/private-space", body),
  overview: async (home: string) => {
    const { today, late, needsDate, soon, next } = await ask<Overview>(`/homes/${home}/overview`);
    const at = placed(home);
    return {
      today,
      late: late.map(at),
      needsDate: needsDate.map(at),
      soon: soon.map(at),
      next: next && at(next),
    };
  },

  things: async (home: string) => (await everything<Thing>(`/homes/${home}/things`, {})).map(placed(home)),
  thing: (home: string, id: string) => ask<WholeThing>(`/homes/${home}/things/${id}`),
  addThing: (home: string, body: Input<typeof addThing>) =>
    send<WholeThing>("POST", `/homes/${home}/things`, body),
  changeThing: (home: string, id: string, body: Input<typeof changeThing>) =>
    send<Thing>("PATCH", `/homes/${home}/things/${id}`, body),
  deleteThing: (home: string, id: string, version: number) =>
    send<void>("POST", `/homes/${home}/things/${id}/delete`, { version }),
  shareThing: (home: string, id: string, body: Input<typeof shareThing>) =>
    send<Output<typeof placeOfThing>>("POST", `/homes/${home}/things/${id}/share`, body),
  copyThing: (home: string, id: string, body: Input<typeof copyThing>) =>
    send<Output<typeof placeOfThing>>("POST", `/homes/${home}/things/${id}/copy`, body),
  changeSchedule: (home: string, id: string, body: Input<typeof changeSchedule>) =>
    send<Schedule>("PATCH", `/homes/${home}/schedules/${id}`, body),

  addSchedule: (home: string, thingId: string, body: Input<typeof addSchedule>) =>
    send<Schedule>("POST", `/homes/${home}/things/${thingId}/schedules`, body),
  deleteSchedule: (home: string, id: string, version: number) =>
    send<void>("POST", `/homes/${home}/schedules/${id}/delete`, { version }),

  /** At most 400 days, both ends included. Open dates, or those of one thing, can be from any period. */
  dates: async (home: string, period: { from: string; to: string; status?: string; thingId?: string }) =>
    (await everything<DueDate>(`/homes/${home}/occurrences`, period)).map(placed(home)),
  changeDate: (home: string, id: string, body: Input<typeof changeDate>) =>
    send<DueDate>("PATCH", `/homes/${home}/occurrences/${id}`, body),
  skipDate: (home: string, id: string, body: Input<typeof skipDate>) =>
    send<Output<typeof settled>>("POST", `/homes/${home}/occurrences/${id}/skip`, body),
  markDone: (home: string, id: string, body: Input<typeof markDone>) =>
    send<Output<typeof settled>>("POST", `/homes/${home}/occurrences/${id}/done`, body),
  addEntry: (home: string, body: Input<typeof addEntry>) =>
    send<Entry>("POST", `/homes/${home}/entries`, body),
  entries: (home: string, thingId: string, after?: string) =>
    ask<Page<Entry>>(`/homes/${home}/entries?${search({ thingId, after })}`),

  history: (home: string, after?: string) => ask<Page<Change>>(`/homes/${home}/history?${search({ after })}`),
  undo: (home: string, change: string) => send<void>("POST", `/homes/${home}/history/${change}/undo`),
  bin: (home: string) => ask<List<BinItem>>(`/homes/${home}/bin`),
  /** A file has no version. */
  restore: (home: string, type: BinItem["type"], id: string, version: number | null) =>
    send<void>("POST", `/homes/${home}/${type}/${id}/restore`, version === null ? undefined : { version }),
  erase: (home: string, type: BinItem["type"], id: string) =>
    send<void>("POST", `/homes/${home}/${type}/${id}/erase`),

  deletionRequest: (home: string, id: string) =>
    ask<DeletionRequest>(`/homes/${home}/deletion-requests/${id}`),
  answerDeletion: (home: string, id: string, answer: "confirm" | "refuse") =>
    send<DeletionRequest>("POST", `/homes/${home}/deletion-requests/${id}/${answer}`),

  deleteFile: (home: string, id: string) => send<void>("POST", `/homes/${home}/files/${id}/delete`),
  addFile: (
    home: string,
    body: { of: { type: "entry"; id: string }; name: string; mediaType: string; bytes: number },
  ) => send<{ id: string }>("POST", `/homes/${home}/files`, body),
  sendFile: (home: string, id: string, bytes: Blob) =>
    ask<Proof>(`/homes/${home}/files/${id}/content`, { method: "POST", body: bytes }),
};

export const addressOfProof = (home: string, id: string) => `/api/v1/homes/${home}/files/${id}/content`;

/** Page after page, until nothing is left. A home has 500 things at most. */
async function everything<Item>(path: string, values: Record<string, string>): Promise<Item[]> {
  const items: Item[] = [];
  let after: string | undefined;
  do {
    const page = await ask<Page<Item>>(`${path}?${search({ ...values, limit: "200", after })}`);
    items.push(...page.items);
    after = page.next ?? undefined;
  } while (after !== undefined);
  return items;
}
