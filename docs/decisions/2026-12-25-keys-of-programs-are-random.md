# The keys of programs are random texts, not signed tokens

- Status: accepted
- Decided by: raka

The plan named the `jwt` plugin of the sign-in library. We leave it out.

## Why

- Switching a connection off has to work on the next call, so every call asks the database anyway. A signed token saves that question, and we could not use the saving.
- A signing key is one more secret: somebody has to make it, change it, keep it out of backups, and act when it leaks. Here a stolen copy of the database opens nothing, because it holds only seals. For up to an hour it also holds the last answer to a program that renews, encrypted with a secret that is not in the database. A backup from that hour keeps it.
- The same tables and the same code serve AI apps later. OAuth and MCP do not say what a key looks like.

## What we rejected

- **Signed tokens (JWT) with a check of the connection.** Two mechanisms for one question.
- **An authorization server of our own.** Less code to read, but the traps of OAuth are known ones, and the library is tested against them.

## What would make us reopen this

- Another service of ours needs to read a key without our database.
- The question to the database shows up in the time of a call.
