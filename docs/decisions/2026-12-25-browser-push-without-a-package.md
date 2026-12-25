# Messages to browsers are locked by our own code

- Status: accepted
- Decided by: captain

`apps/server/src/push/seal.ts` locks and signs each message with the crypto that Node already has.

## Why

- It is less than 80 lines, and the standard has a worked example ([RFC 8291, section 5](https://www.rfc-editor.org/rfc/rfc8291#section-5)). A test checks that we get the same bytes.
- We need our own list of allowed hosts, our own time limit and no redirects, so little of a package would be left to use.

## What we rejected

- **The package `web-push`.** It sends by itself, and it is one more package that somebody could take over.

## What would make us reopen this

- Browsers ask for another way of locking.
