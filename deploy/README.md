# Deploy

[The plan](../docs/plan/hosting.md) says why it is built like this. This page has the steps.

| File | For |
| --- | --- |
| [Dockerfile](Dockerfile) | The three images |
| [compose.yaml](compose.yaml) | One environment: `bumi-web`, `bumi-server`, `bumi-worker`, `bumi-ops` |
| [compose.test.yaml](compose.test.yaml), [test.sh](test.sh) | Tries all of it, from an empty database to a restored backup |
| [Caddyfile](Caddyfile) | What `bumi-web` sends itself, and what it hands to the server |
| [staging.yml](../.github/workflows/staging.yml) | Every merge: build, try, publish, tell the server, look whether it arrived |

## A new environment

The database already runs, in the same project of Coolify and without a public port.

1. Make a resource of the type Docker Compose from this repository, branch `main`, file `deploy/compose.yaml`. Turn off automatic deployment on a push, because the images are not ready at that moment.
2. Give `bumi-web` the domain, with port 8080. No other part gets one.
3. Fill in the settings below. Coolify makes up everything that begins with `SERVICE_`.
4. Copy `SERVICE_HEX_64_BACKUP` into the password manager of the owner. **Without it no backup can be read.** It must never change while old backups matter.
5. In the storage for backups, set these rules. They need the owner's account, because the key of the app must not be able to change them.

   | Folder | Cannot be deleted for | Is deleted after |
   | --- | --- | --- |
   | `hourly/` | 6 days | 7 days |
   | `weekly/` | 34 days | 35 days |

6. Deploy. Then give each sign in the alarm service the time from [the plan](../docs/plan/hosting.md#alarms).
7. Stop `bumi-worker` for 15 minutes and look whether the owner gets the email.

| Setting | Value |
| --- | --- |
| `APP_ENV` | `staging` or `production` |
| `STACK_NAME` | A different one for each environment, such as `bumi-staging` |
| `IMAGE_TAG` | `staging`, which follows every merge. In production the exact commit that was tried on staging |
| `PUBLIC_URL` | `https://<domain>` |
| `DATABASE_ADMIN_URL` | The internal address from the page of the database |
| `DATABASE_HOST`, `DATABASE_NAME` | The host and the name in that address |
| `DATABASE_NETWORK` | The network of the database. Coolify calls it `coolify` |
| `HEALTHCHECKS_PING_KEY`, `BACKUP_S3_…` | From the owner. [The plan](../docs/plan/hosting.md#settings) has the list |
| `WEB_MEMORY`, `WEB_CPUS`, and the same for `SERVER`, `WORKER` and `OPS` | The limits, such as `512m` and `0.5` |

The workflow reads three secrets from the GitHub environment `staging`. Without them it publishes the images and stops there. The environment should accept only the branch `main`.

| Secret | Value |
| --- | --- |
| `DEPLOY_URL` | The deploy webhook of the resource in Coolify |
| `DEPLOY_TOKEN` | A token that can only deploy, and only this environment |
| `PUBLIC_URL` | The same as above |

## Going back

Set `IMAGE_TAG` to the full commit that worked, and deploy. The database stays as it is, because its tables always fit the version before.

## Restoring a backup

Try this on staging first. In the terminal of `bumi-ops`:

```bash
node src/fetch-backup.ts newest /tmp/backup    # or hourly/2027-01-20T080000Z, as the storage shows it
```

1. Stop `bumi-server` and `bumi-worker`.
2. Make a new, empty database next to the old one. Keep the old one.
3. Restore as the administrator, from the terminal of `bumi-ops`:

   ```bash
   pg_restore --exit-on-error --dbname "<DATABASE_ADMIN_URL with the new name>" /tmp/backup && rm /tmp/backup
   ```

4. Change `DATABASE_NAME` and `DATABASE_ADMIN_URL` to the new name.
5. Start `bumi-worker`, then `bumi-server`.

On another database server the logins are missing. Before step 2, start `bumi-worker` there once with any other empty database. It makes them.
