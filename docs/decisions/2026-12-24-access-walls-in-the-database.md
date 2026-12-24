# The database checks access again, with its own login for each door

- Status: accepted
- Decided by: captain

Every command checks who may do what. PostgreSQL repeats the check for each row, and web, AI, sign-in, worker and backup each have their own login. The history is written by the database.

## Why

A forgotten check is the most common serious mistake in an app like this. With two walls, one mistake shows nothing. The AI login has no right to delete at all, so no clever text can talk it into that. [More than 130 checks](../../apps/server/test/walls.sql) show that the walls hold on PostgreSQL 18.

A reviewer who tried to break the first version found ways for a hostile member to take over a home or to destroy a proof. So the database now also fills in who did what, and steps with a waiting time are functions that nobody can shorten.

## What we rejected

- Checks only in the code. Simpler, with nothing behind them.
- One database for each household. Migrations and backups would grow with each family, and a person can belong to several homes.

## What would make us reopen this

Pages become slow because of the row checks, measured on staging.
