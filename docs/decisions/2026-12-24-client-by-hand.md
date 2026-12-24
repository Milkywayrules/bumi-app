# The web app has a small client of its own, without Orval and TanStack Query

- Status: accepted
- Decided by: captain

`apps/web/src/api.ts` is the only file that knows the addresses of the server. The router loads the data of a page before it opens, and after a change the page asks the router to load again.

## Why

- **The types already are the contract.** The page takes them from the schemas in `packages/contract`, so a changed field breaks the build. A generated client would say the same a second time.
- **The first page has to stay below 170 kB.** Zod alone would take a large part of that, so the schemas stay on the server, which checks everything anyway.
- **We load little.** A household has a few dozen bills. Loading a page again after each change is one short request, and nobody sees an old amount from a cache.

## What we rejected

- **Orval.** It writes many files for about thirty addresses, and we would still need our own handling of errors.
- **TanStack Query.** It is good at sharing and refreshing many small pieces of data. We have whole pages, and the router does that.

## What would make us reopen this

Two parts of one page need the same data at different times, the app must work without a connection, or somebody outside this repository wants a client. For the last one the OpenAPI file is ready.
