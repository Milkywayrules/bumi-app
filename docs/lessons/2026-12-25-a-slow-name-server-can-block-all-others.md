# A time limit on a request does not end its name lookup

- Status: covered by `UV_THREADPOOL_SIZE` in [the image](../../deploy/Dockerfile)
- Seen: 1

## What happened

A review found it before it was merged. The server reads the description of an AI app from an address that a stranger names. After 5 seconds we give up, but the lookup of the name goes on. Node does two of them at once, and every other lookup waits behind them, also the one for our own database.

## Why

`dns.lookup` runs on the few threads of Node, and nothing can cancel it there. The limit of the library is 16 open lookups, which is more than Node has room for.

## What prevents it

The image gives Node 64 threads, so 32 lookups fit. Before we add another place where a stranger names an address, count its lookups too.
