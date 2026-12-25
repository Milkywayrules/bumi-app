# Hosting

Two environments, `staging` and `production`, set by `APP_ENV`. Staging is ready to be connected, and production comes before stage 6. A third value, `local`, is for tests and computers of the crew, and never for a deployment. Same images, separate domain, database, buckets, keys and bot. Nothing depends on Coolify, which runs them for us.

| Part | Address | Can reach the database as |
| --- | --- | --- |
| `web` | `https://<domain>`, the only door from outside. It hands `/api`, `/mcp`, `/telegram` and `/.well-known` to `server` | |
| `server` | None of its own | `app_web`, `app_ai`, `app_auth` |
| `worker` | None | `app_worker`. As the administrator while it starts, to make the logins and update the tables |
| `ops` | None | `app_backup` |

Three images: `web`, `server` (also starts the worker) and `ops`, which has PostgreSQL's own tools. Paths are passed on as they are, without cutting the prefix. [deploy/README.md](../../deploy/README.md) has the steps for a server.

## From a merge to a server

```mermaid
flowchart LR
  M[Merge] --> I[Images, tested<br/>as a whole] --> S[Staging, by itself] --> C[Smoke check] --> P[Production, by hand<br/>with the same images]
```

- **Tables change in two steps.** The tables must fit the new version and the one before, so a column is added first and removed one release later. Going back means starting the previous images. The database stays.
- **The domain that sends our email needs SPF, DKIM and DMARC.** Without them, mail programs cannot tell a false code from ours.
- **No ports on the server** except those of the proxy. The database is never open to the internet.
- The health check of the server asks the database. Start with the worker, which updates the tables. The server waits for it.
- `TRUSTED_IP_HEADER` is `x-real-ip`, set by `web`. Other apps on the network of the database can reach `server` without `web`, so the limits for sign-in must not trust this header alone. Change it before putting any other service in front.
- Memory and processor limits are set for every part, so that a mistake in one part cannot stop the others. The numbers are kept privately.

## Settings

| Setting | Part |
| --- | --- |
| `APP_ENV`, `PUBLIC_URL` | server, worker, ops |
| `SERVER_ADDRESS` | web. The compose file sets it |
| `DATABASE_WEB_URL`, `DATABASE_AI_URL`, `DATABASE_AUTH_URL` | server |
| `DATABASE_ADMIN_URL`, `DATABASE_WORKER_URL`, and the four other database settings | worker. It makes the logins and gives each the password from its address |
| `DATABASE_BACKUP_URL`, `BACKUP_KEY`, `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` | ops |
| `AUTH_SECRET`, `TRUSTED_IP_HEADER`, `SIGN_UP_EMAILS` | server |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | server, worker |
| `MAIL_FROM`, `MAIL_PER_DAY`, `RESEND_API_KEY` | server, worker |
| `TELEGRAM_BOT_TOKEN`, one bot for each environment | server, worker |
| `HEALTHCHECKS_PING_KEY`, one project for each environment | server, worker, ops |

Each part stops at once with a clear message when a setting is missing or wrong, or when it gets one of another part. Without a token for Telegram, nobody is offered Telegram. Email is required everywhere but in `local`. The worker makes the key that signs the links to stop emails and stores it in the database.

## Backups

- A full, encrypted copy every hour under `hourly/`, kept for 7 days, and one a week under `weekly/`, kept for 35 days. The storage deletes them by its own rules. A second provider comes before stage 5.
- Once a week `ops` downloads the newest copy, restores it into a throwaway database and compares the numbers of rows. Only a copy that passed goes to `weekly/`. After a start, `ops` believes a stored copy only when its key opens it, so a planted file cannot stop the backups.
- The readable copy never touches the disk, except for a moment inside `ops` during that test and after a start, and during a real restore.
- Files are not in this copy. The app erases one after 30 days in the bin, or at once when somebody empties the bin or closes a home where nobody else lives. Before stage 5, `ops` also copies new files to the second provider, and removes them there when they are erased.
- `ops` writes the journal to the same storage, sealed, under `journal/`, within a minute. When that fails, the sign for backups stays away.
- The storage locks young copies, so a stolen key cannot delete them.
- `ops` needs the key to test a restore, so it is on the server and also in the owner's password manager. Without it nothing can be restored.

**Restore:** stop server and worker, restore into a new database, repeat the journal from the storage, then start both. All sessions, AI connections, Telegram links, ownership claims and open invitations end, and everyone signs in again. [The steps](../../deploy/README.md#restoring-a-backup) are part of `deploy/test.sh`. Try them again on the real server before stage 6.

## Alarms

An outside service expects a sign of life and writes to the owner when it stays away.

| Sign | Set the alarm to | Missing means |
| --- | --- | --- |
| `site` | 5 minutes | The page or the API does not open from outside |
| `reminders` | 5 minutes | The worker stands still, or messages that should have left are still waiting |
| `mail` | hour | More than 70% of today's email is used, or all of the part for codes, reminders or news |
| `backup` | hour | No copy of the last hour, or no good restore test for more than a week |

Only the name of the sign leaves our server. The alarm service makes a new sign by itself, but then waits a whole day before it writes. So set the time from this table by hand, once for each environment.
