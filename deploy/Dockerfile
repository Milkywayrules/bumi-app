# The three images: server (also the worker), ops and web. deploy/test.sh builds and tries them.
# A digest is a fixed version. Change it together with .node-version, and the database also in
# compose.test.yaml and apps/server/test/postgres.ts.

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS packages
WORKDIR /app
COPY . .
# The secret `ca` is for a computer behind a proxy with its own certificate. Elsewhere it is empty.
RUN --mount=type=secret,id=ca NODE_EXTRA_CA_CERTS=/run/secrets/ca \
  npm install --global --ignore-scripts --no-audit --no-fund \
  "$(node -p 'require("./package.json").packageManager')"

FROM packages AS server-files
RUN --mount=type=secret,id=ca NODE_EXTRA_CA_CERTS=/run/secrets/ca \
  pnpm install --prod --frozen-lockfile --filter "@app/server..."
RUN mkdir /out && cp -a --parents \
  node_modules packages/contract packages/messages \
  apps/server/package.json apps/server/node_modules apps/server/src /out

FROM packages AS web-files
RUN --mount=type=secret,id=ca NODE_EXTRA_CA_CERTS=/run/secrets/ca \
  pnpm install --frozen-lockfile --filter "@app/web..."
RUN pnpm --filter @app/web build && node deploy/write-headers.mjs > /headers.caddy

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS server
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
COPY --from=server-files /out /app
WORKDIR /app/apps/server
USER node
ARG APP_VERSION=dev
# A stranger can name an address whose name server never answers. The library that reads it stops at 16 such
# lookups, and Node does half as many at once as this number. Ours for the database must never wait behind them.
ENV NODE_ENV=production APP_VERSION=$APP_VERSION UV_THREADPOOL_SIZE=64
CMD ["node", "src/api.ts"]

FROM postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5 AS ops
COPY --from=server /usr/local/bin/node /usr/local/bin/node
COPY --from=server /usr/lib/libatomic.so.1 /usr/lib/
COPY --from=server /app /app
WORKDIR /app/apps/server
USER postgres
ARG APP_VERSION=dev
ENV NODE_ENV=production APP_VERSION=$APP_VERSION
ENTRYPOINT []
CMD ["node", "src/ops.ts"]

FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
# The program may open port 80 as any user. A copy loses that right, and then it starts without any rights.
RUN cp /usr/bin/caddy /tmp/caddy && mv /tmp/caddy /usr/bin/caddy
COPY --from=web-files /headers.caddy /app/deploy/Caddyfile /etc/caddy/
COPY --from=web-files /app/apps/web/dist /srv
USER 1000
