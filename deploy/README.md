# Deploy

[The plan](../docs/plan/hosting.md) says why it is built like this. This page has the steps.

| File | For |
| --- | --- |
| [Dockerfile](Dockerfile) | The three images |
| [compose.yaml](compose.yaml) | One environment: `kabumi-web`, `kabumi-server`, `kabumi-worker`, `kabumi-ops` |
| [compose.test.yaml](compose.test.yaml), [test.sh](test.sh) | Tries all of it, from an empty database to a restored backup |
| [Caddyfile](Caddyfile) | What `kabumi-web` sends itself, and what it hands to the server |
| [staging.yml](../.github/workflows/staging.yml) | Every merge: build, try, publish, tell the server, look whether it arrived |

## A new environment

It needs Coolify 4.7.12 or newer with its usual proxy, Traefik. The database already runs, in the same project and without a public port.

1. After the very first merge, and after the repository got a new name, check that the three packages of the repository are public in GitHub, or the server may not download them. In a public repository they usually are.
2. Make a resource of the type Docker Compose from this repository, branch `main`, file `deploy/compose.yaml`.
3. **Turn on raw Compose deployment.** Without it, Coolify gives every part the settings of all. `kabumi-server`, `kabumi-worker` and `kabumi-ops` then refuse to start, but `kabumi-web` does not notice. If that ever happened, replace all passwords and keys.
4. Turn off automatic deployment, because the images are not ready at the moment of a push. Keep preview deployments off, because a stranger could bring another compose file.
5. Fill in the settings below. Set no domain in Coolify, because the compose file already names it for the proxy.
6. Copy `SERVICE_HEX_64_BACKUP` into the password manager of the owner. **Without it no backup can be read.** It must never change while old backups matter. When this environment replaces a lost one, enter its old key here before the first deployment.
7. In the storage for backups, set these rules. They need the owner's account, because the key of the app must not be able to change them.

   | Folder | Cannot be deleted for | Is deleted after |
   | --- | --- | --- |
   | `hourly/` | 6 days | 7 days |
   | `weekly/` | 34 days | 35 days |
   | `journal/` | 59 days | 60 days |

8. Deploy. Run `env` in the terminal of `kabumi-web`, and look that it shows no password or key.
9. Give each sign in the alarm service the time from [the plan](../docs/plan/hosting.md#alarms). Then stop `kabumi-worker` for 15 minutes and look whether the owner gets the email.

| Setting | Value |
| --- | --- |
| `APP_ENV` | `staging` or `production` |
| `STACK_NAME` | A different one for each environment, such as `kabumi-staging` |
| `IMAGE_TAG` | `staging`, which follows every merge |
| `PUBLIC_HOST`, `PUBLIC_URL` | `<domain>` and `https://<domain>` |
| `PROXY_NETWORK` | The id of this resource, from its address in Coolify. Coolify makes a network with that name for the proxy |
| `DATABASE_ADMIN_URL` | The internal address from the page of the database |
| `DATABASE_HOST`, `DATABASE_NAME` | The host and the name in that address |
| `DATABASE_NETWORK` | The network of the database. Coolify calls it `coolify` |
| `SIGN_UP_EMAILS` | Who may make an account: addresses with commas between them. `*` lets everybody in |
| `MAIL_FROM`, `RESEND_API_KEY` | The sender, such as `Name <hello@example.com>`, and the key of the email company. Both from the owner |
| `MAIL_PER_DAY` | How many emails the plan of the email company allows, 100 when it is empty |
| `TELEGRAM_BOT_TOKEN` | The token of a bot from @BotFather, one bot for each environment, from the owner. The server tells Telegram its address by itself. When it is empty, nobody is offered Telegram |
| `SERVICE_PASSWORD_…`, `SERVICE_HEX_64_BACKUP`, `SERVICE_HEX_64_AUTH` | Coolify makes them up. If one stays empty, enter what `openssl rand -hex 32` prints |
| `HEALTHCHECKS_PING_KEY`, `S3_…`, `BACKUP_S3_…` | From the owner. [The plan](../docs/plan/hosting.md#settings) has the list |
| `WEB_MEMORY`, `WEB_CPUS`, and the same for `SERVER`, `WORKER` and `OPS` | The limits, such as `512m` and `0.5` |

The workflow reads three secrets from the GitHub environment `staging`. Without them it publishes the images and stops there. **First let the environment accept only the branch `main`**, or a workflow on any branch could read them.

| Secret | Value |
| --- | --- |
| `DEPLOY_URL` | The deploy webhook of the resource in Coolify |
| `DEPLOY_TOKEN` | A token that can only deploy, and only this environment |
| `PUBLIC_URL` | The same as above |

Production is not ready yet. It will name its images by digest, because a tag can be moved after it was tried on staging.

## Going back

Set `IMAGE_TAG` to the full commit that worked, and deploy. Images from before 25 December 2026, 14:30 UTC, have the old name, so they also need `IMAGES=ghcr.io/milkywayrules/bumi-app`. The database stays as it is, because its tables always fit the version before.

## Restoring a backup

Try this on staging first. Stored copies are named after their time, such as `hourly/2027-01-20T080000Z`.

1. Stop `kabumi-server` and `kabumi-worker`. If the old database still works, wait two minutes, so that `kabumi-ops` stores the last notes about what was erased and who left.
2. Make a new, empty database next to the old one. Keep the old one. On another database server the logins are missing, so before this, start `kabumi-worker` there once with any other empty database. It makes them.
3. In the terminal of `kabumi-ops`, fetch the copy. After a loss, name the last good one instead of `newest`, because an empty new app makes copies too. Do the same when `newest` fails or is far bigger than usual.

   ```bash
   node src/fetch-backup.ts newest /tmp/backup
   ```

4. Restore it as the administrator of the database. It asks for the password, which would be readable for others in the command itself:

   ```bash
   pg_restore --exit-on-error --host <host> --username <administrator> --password --dbname <new name> /tmp/backup
   ```

5. Beside the copy lies `/tmp/backup.sql`. It erases again what was erased since then, also homes whose 30 days were over, keeps away who left, and ends all sessions, AI connections, Telegram links, ownership claims and open invitations. The fetch says how much of each it repeats:

   - `unread` is more than 0: something is missing, or somebody planted a file. The log above names each. `kabumi-ops` logs `journal stored` with the name of every part that is ours. Ignore a name only when its logs reach back to that time and do not have it.
   - `erased` is far more than people could have thrown away: stop, because somebody can have broken in. Then leave the lines with `'-infinity'` out.

   ```bash
   psql --set ON_ERROR_STOP=1 --host <host> --username <administrator> --password --dbname <new name> --file /tmp/backup.sql
   ```

   At the end it lists homes that have no owner now, because the new one was named after this copy. Where nobody lives there either, the worker closes the home within an hour and erases it after 30 days. That is right for a home that ended, but somebody can also have moved in after this copy, so keep the list in case they ask. `erase_after` means that the home was closing in this copy. Its last owner can have closed it and then deleted their account, or opened it again and left it to somebody else, so ask the people who live there before that day. Give each of the others the oldest member who still lives there as owner: `update app.membership set role = 'owner' where household_id = '…' and person_id = '…' and approved_at is not null and left_at is null;`

   Then remove both files, also when a step failed: `rm /tmp/backup /tmp/backup.sql`

6. Change `DATABASE_NAME` and `DATABASE_ADMIN_URL` to the new name, and deploy the whole resource. A restart is not enough: it keeps the old settings, and `kabumi-ops` would go on copying the old database.
