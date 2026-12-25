import type { Person } from "../http/command.ts";

/**
 * A tool for AI apps calls the same commands as everybody else, with the same limits and refusals. We know
 * already who asks. That stands beside the request and not in it, so nobody can send it from outside.
 */
export function insideCalls() {
  const callers = new WeakMap<Request, Person>();
  return {
    as(person: Person, request: Request): Request {
      callers.set(request, person);
      return request;
    },
    callerOf: (request: Request) => callers.get(request),
  };
}
