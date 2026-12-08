# Build context is the repo root:
#   docker build -f apps/dashboard/Dockerfile -t settleupi-dashboard .
FROM node:22-alpine AS build
WORKDIR /repo

# Install with only the manifests first so this layer is cached until dependencies change.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/react/package.json packages/react/
COPY packages/react-native/package.json packages/react-native/
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
RUN npm ci --ignore-scripts

COPY packages/core packages/core
COPY packages/react packages/react
COPY apps/dashboard apps/dashboard
RUN npm run build -w @settleupi/core \
 && npm run build -w @settleupi/react \
 && npm run build -w @settleupi/dashboard

FROM nginx:1.27-alpine
COPY apps/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/dashboard/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
