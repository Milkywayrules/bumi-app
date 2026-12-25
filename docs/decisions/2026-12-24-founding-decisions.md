# Kabumi helps Indonesian households remember what the house needs

- Status: accepted
- Decided by: owner

The owner's brief and the answers that followed. "Default" marks a recommendation by the captain that the owner saw and did not change. A default is easier to reopen.

## Product

| Topic | Decision | From |
| --- | --- | --- |
| Version one | Bills, vehicles and appliances, with the full plan below | owner |
| For whom | Households in Indonesia, in Indonesian and English, with wording as human as possible | owner |
| First household | The owner's own. Public sign-up opens once it works well there | default |
| Members | Several people per household, each with a login. A person can join several households | default |
| Roles | Owner and member. Everyone sees everything. Only the owner manages people or deletes the household. Narrowed later by [private items](2026-12-24-private-items.md) | default |
| Money | We record costs, dates and proof of payment. We never move money | default |
| Reminders | In the app, by email, by browser notification and by Telegram. No WhatsApp | owner |
| Sign-in | A one-time code by email. Google later | owner |
| AI access | A command line tool and an MCP server | owner |
| What an AI may do | Read, add and edit. A person confirms every deletion. A connection covers one chosen household, can be switched off, and leaves a history | default |
| Mobile app | Not planned, and not ruled out | owner |
| Voice | "Kamu", like a helpful neighbour, warm and short | default |
| Price | Free at first. No ads, and no selling of data | default |

## How we build

| Topic | Decision | From |
| --- | --- | --- |
| Layout | Backend and frontend are separate parts | owner |
| Look | shadcn/ui with Base UI primitives and Tailwind CSS, with a playground for each component | owner |
| Environments | Staging and production only, set by `APP_ENV` | owner |
| License | AGPL-3.0, public from the first day | default |
| Imitation | We study other products and add our own touch. No copied code, text, images or distinctive look, and nothing that breaks their terms | owner |

## Who decides what

| The owner approves | The captain decides and reports |
| --- | --- |
| Spending money | Everything else, including code, design details, documents, merges and the order of work |
| Posting publicly as Kabumi | |
| The first production launch | |
| Deleting real user data | |
| Changing the product direction, the name or the license | |

While a question waits for the owner, work goes on with the recommended option if it can be undone. Silence is never a yes for the left column.

## Why

The owner wants a finished app for a real household and wants the crew to carry the work. Clear limits let the crew move without asking about each step.

## What we rejected

- A smaller first version with one kind of reminder and no AI access. It was offered, and the owner chose the full plan.
- WhatsApp reminders.

## What would make us reopen this

What the first household actually uses, or a conflict around the name.
