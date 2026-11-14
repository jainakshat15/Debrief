# syntax=docker/dockerfile:1.7
#
# Debrief images. Build from the repository root:
#
#   docker build -f docker/Dockerfile --target app     -t debrief-app .
#   docker build -f docker/Dockerfile --target worker  -t debrief-worker .
#   docker build -f docker/Dockerfile --target migrate -t debrief-migrate .
#
# No runtime secrets are needed at build time (src/lib/env.ts parses env lazily).

ARG NODE_IMAGE=node:26-bookworm-slim

# ---------------------------------------------------------------- base
FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------- deps (all dependencies, for building)
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---------------------------------------------------------------- prod-deps (runtime dependencies only; includes tsx)
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# ---------------------------------------------------------------- build
FROM base AS build
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---------------------------------------------------------------- app (Next.js standalone server)
FROM ${NODE_IMAGE} AS app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 1001 debrief \
 && useradd --system --uid 1001 --gid debrief --home /app debrief
COPY --from=build --chown=debrief:debrief /app/.next/standalone ./
COPY --from=build --chown=debrief:debrief /app/.next/static ./.next/static
COPY --from=build --chown=debrief:debrief /app/public ./public
# Migrations are read from process.cwd()/drizzle (DB_AUTO_MIGRATE / PGlite).
COPY --from=build --chown=debrief:debrief /app/drizzle ./drizzle
USER debrief
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1
CMD ["node", "server.js"]

# ---------------------------------------------------------------- source runtime (worker + migrate run TS via tsx)
FROM base AS source-runtime
ENV NODE_ENV=production
RUN groupadd --system --gid 1001 debrief \
 && useradd --system --uid 1001 --gid debrief --home /app debrief
COPY --from=prod-deps --chown=debrief:debrief /app/node_modules ./node_modules
COPY --chown=debrief:debrief package.json package-lock.json tsconfig.json ./
COPY --chown=debrief:debrief src ./src
COPY --chown=debrief:debrief scripts ./scripts
COPY --chown=debrief:debrief drizzle ./drizzle
USER debrief

# ---------------------------------------------------------------- worker (long-running job worker)
FROM source-runtime AS worker
# The worker exits non-zero if it cannot reach the database; restart policy handles recovery.
CMD ["npm", "run", "worker"]

# ---------------------------------------------------------------- migrate (one-shot: apply migrations)
FROM source-runtime AS migrate
CMD ["npm", "run", "db:migrate"]
