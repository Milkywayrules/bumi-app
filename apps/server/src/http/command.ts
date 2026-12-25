import { type ErrorCode, errorStatus, limits, problem, read } from "@app/contract";
import type { OpenAPIHono } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { z } from "zod";
import { bytesOut } from "./bytes.ts";
import { Refusal } from "./refusal.ts";
import { inTurn } from "./turns.ts";

/** A program that a person let into one home, such as the command line tool. */
export type Program = { connectionId: string; homeId: string; canWrite: boolean; isClosing: boolean };
/** With a program there is no browser, so it has neither a session nor an address. */
export type Person = { id: string; email: string; sessionId: string; program?: Program };
/** `inside` is who asks, when a tool for AI apps calls a command. */
export type Env = { Variables: { requestId: string; inside?: Person | undefined } };
export type App = OpenAPIHono<Env>;

/** Finds out who asks, or null. */
export type WhoAsks = (c: Context<Env>) => Promise<Person | null>;

type Schema = z.ZodType;
const bytes = { schema: { type: "string", format: "binary" } } as const;
export type Shape = z.ZodObject;
export type Command<Params, Search, Body, Answer> = {
  method: "get" | "post" | "patch";
  /** As in OpenAPI, such as /api/v1/homes/{homeId}. */
  path: `/api/v1/${string}`;
  /** The name of the function in the clients. */
  name: string;
  params?: Params;
  /** What stands after the question mark. */
  search?: Search;
  body?: Body;
  /** The body is a file. The command reads it itself, with `readBytes`. */
  takesBytes?: boolean;
  /** Without it the answer is empty. */
  answer?: Answer;
  /** What it can refuse, beside what every command refuses. */
  refuses?: ErrorCode[];
  /** Whether a program may call it too. `"off"` also works for one that may only read. */
  programs?: true | "off";
  /** Files can take minutes, so they wait apart from everything else that the person does. */
  line?: "uploads" | "opens" | "downloads";
};
type Out<S> = S extends Schema ? z.output<S> : undefined;
export type In<S> = S extends Schema ? z.input<S> : void;
export type Asked<Params, Search, Body> = {
  params: Out<Params>;
  search: Out<Search>;
  body: Out<Body>;
  c: Context<Env>;
};

/**
 * Adds commands to the app and to the OpenAPI file. Every request is read with its schema, and every
 * answer too, so that a column that nobody meant to show never leaves the server.
 */
export function commands(app: App, whoAsks: WhoAsks) {
  // By name, or the OpenAPI file would repeat it for every answer that can go wrong.
  const wrong = app.openAPIRegistry.register("Problem", problem.clone());
  function add<Params, Search, Body, Answer>(
    command: Command<Params, Search, Body, Answer>,
    findPerson: ((c: Context<Env>) => Promise<Person>) | null,
    work: (person: Person | null, asked: Asked<Params, Search, Body>) => Promise<In<Answer>>,
  ) {
    const {
      method,
      path,
      name,
      params,
      search,
      body,
      answer,
      takesBytes,
      programs,
      refuses = [],
    } = command as Command<Shape | undefined, Shape | undefined, Schema | undefined, Schema | undefined>;
    const status = answer ? 200 : 204;
    const codes: ErrorCode[] = [
      ...(params || search || body ? (["invalid"] as const) : []),
      ...(findPerson ? (["sign_in_needed", "too_many"] as const) : []),
      ...(method === "get" ? [] : (["wrong_origin"] as const)),
      ...(programs === true && method !== "get" ? (["only_reads"] as const) : []),
      // Of a program, which hears it for every command that is not for programs.
      ...(findPerson && !programs ? (["not_allowed"] as const) : []),
      ...(programs === true ? (["home_is_closing"] as const) : []),
      ...(body || takesBytes ? (["wrong_type", "too_large"] as const) : []),
      ...refuses,
      "broken",
    ];
    app.openAPIRegistry.registerPath({
      method,
      path,
      operationId: name,
      request: {
        ...(params && { params }),
        ...(search && { query: search }),
        ...(body && { body: { required: true, content: { "application/json": { schema: body } } } }),
        ...(takesBytes && { body: { required: true, content: { "application/octet-stream": bytes } } }),
      },
      responses: {
        [status]: {
          description: "Done",
          ...(answer && {
            content: answer === bytesOut ? { "*/*": bytes } : { "application/json": { schema: answer } },
          }),
        },
        ...Object.fromEntries(
          [...new Set(codes.map((code) => errorStatus[code]))].map((number) => [
            number,
            {
              description: [...new Set(codes)].filter((code) => errorStatus[code] === number).join(", "),
              content: { "application/problem+json": { schema: wrong } },
            },
          ]),
        ),
      },
    });
    app.on(method.toUpperCase(), path.replaceAll(/\{(\w+)\}/g, ":$1"), async (c) => {
      // First of all, so that a stranger learns nothing about what a command expects.
      const person = findPerson && (await findPerson(c));
      if (person?.program) {
        if (!programs) throw new Refusal("not_allowed");
        // The database shows a program nothing of such a home. It can still say goodbye.
        if (person.program.isClosing && programs !== "off") throw new Refusal("home_is_closing");
        if (method !== "get" && programs !== "off" && !person.program.canWrite)
          throw new Refusal("only_reads");
      }
      const asked = {
        params: params && readOrRefuse(params, c.req.param()),
        search: search && readOrRefuse(search, c.req.query()),
        body: body && readOrRefuse(body, await jsonOf(c)),
        c,
      } as Asked<Params, Search, Body>;
      const result = await work(person, asked);
      if (result instanceof Response) return result;
      return answer ? c.json(answer.parse(result) as object, 200) : c.body(null, 204);
    });
  }

  return {
    /** For somebody who is not signed in yet. */
    forAnyone<Params, Search, Body, Answer>(
      command: Command<Params, Search, Body, Answer>,
      work: (asked: Asked<Params, Search, Body>) => Promise<In<Answer>>,
    ) {
      add(command, null, (_, asked) => work(asked));
    },
    forPerson<Params, Search, Body, Answer>(
      command: Command<Params, Search, Body, Answer>,
      work: (person: Person, asked: Asked<Params, Search, Body>) => Promise<In<Answer>>,
    ) {
      add(command, personOrRefuse, (person, asked) =>
        inTurn(command.line ? `${command.line} ${person!.id}` : person!.id, () => work(person!, asked)),
      );
    },
  };

  async function personOrRefuse(c: Context<Env>): Promise<Person> {
    const person = await whoAsks(c);
    if (!person) throw new Refusal("sign_in_needed");
    return person;
  }
}

function readOrRefuse(schema: Schema, input: unknown): unknown {
  const result = read(schema, input);
  if (!result.ok) throw new Refusal("invalid", { fields: result.fields.slice(0, limits.pageSize) });
  return result.value;
}

async function jsonOf(c: Context<Env>): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(c.req.header("Content-Type") ?? ""))
    throw new Refusal("wrong_type");
  try {
    return await c.req.json();
  } catch (error) {
    // Too large is not the same as wrong, and only the first knows itself.
    if (error instanceof SyntaxError) throw new Refusal("invalid");
    throw error;
  }
}
