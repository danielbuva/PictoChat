# syntax=docker/dockerfile:1
# PictoChat: one Node process serving the static client and the /ws hub.

# ---- build: compile client (Vite) and server (esbuild bundle) ---------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY shared shared
COPY server server
COPY client client
COPY scripts/check-dist.mjs scripts/
# Non-secret client flag, enabled only for selected builds.
ARG VITE_PUBLIC_ROOMS=false
RUN VITE_PUBLIC_ROOMS="$VITE_PUBLIC_ROOMS" npm run build

# ---- runtime deps: only the server's production dependencies (just `ws`) ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --workspace=@pictochat/server --include-workspace-root=false --no-audit --no-fund \
 && rm -rf node_modules/@pictochat

# ---- runtime ----------------------------------------------------------------
FROM node:22-alpine
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/health >/dev/null || exit 1
CMD ["node", "server/dist/main.js"]
