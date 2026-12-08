# syntax=docker/dockerfile:1
# Build from the repository root:  docker build -f apps/api/Dockerfile -t settleupi-api .

# ---- build: install everything the API needs, compile core -> server -> api
FROM node:22-alpine AS build
WORKDIR /app
COPY . .
# Only the api workspace and the workspaces it depends on (core, server) are installed.
RUN npm ci --workspace=@settleupi/api --include-workspace-root \
 && npm run build -w @settleupi/core \
 && npm run build -w @settleupi/server \
 && npm run build -w @settleupi/api

# ---- deps: production dependencies only
FROM node:22-alpine AS deps
WORKDIR /app
COPY . .
RUN npm ci --omit=dev --workspace=@settleupi/api \
 && npm cache clean --force
# Compiled output and SQL from the build stage; drop sources we no longer need.
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/apps/api/dist apps/api/dist
RUN rm -rf packages/*/src packages/*/test apps/*/src apps/*/test apps/*/demo

# ---- runtime
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# node_modules holds symlinks to the workspace folders, so the layout is kept as-is.
COPY --from=deps --chown=node:node /app /app
USER node
EXPOSE 4000
# /health also pings the database, so an unhealthy container means "cannot serve payments".
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-4000}/health" || exit 1
CMD ["node", "apps/api/dist/main.js"]
