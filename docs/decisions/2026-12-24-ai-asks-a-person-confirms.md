# An AI can ask for a deletion, and a person confirms it in the web app

- Status: accepted
- Decided by: captain

CLI and MCP sign in through one OAuth 2.1 server of our own. Each connection covers one household, reads or edits, and stops on the next call after it is switched off. For a deletion the AI gets a link. A signed-in person sees each item there and confirms.

## Why

An AI reads text that others wrote, such as a note or the name of a bill. Such a text can tell it to delete something and to claim that the user agreed. A confirmation inside the chat cannot tell the difference. A page that the AI cannot press can.

We ran the whole path with a test client: permission, household choice, a call, renewing, switching off, and a refused call after that.

## What we rejected

- A question inside the chat before deleting, or a `--yes` switch.
- API keys that people copy. They don't expire and end up in chats.
- Signing in by typing a short code from another device. Attackers can send such a code to somebody else.
- Open registration of clients. The current MCP specification marks it as deprecated.

## What would make us reopen this

A large AI app can only connect in another way.
