# Multi-stage Dockerfile for Krikbuzz Live TypeScript Server
# Build from repository root: docker build -f server/Dockerfile -t krikbuzz-live-server .

FROM node:24-slim AS builder
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci --workspace=@krikbuzz/server

COPY server/tsconfig.json ./server/tsconfig.json
COPY server/src ./server/src

RUN npm --workspace=@krikbuzz/server run build

FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV SQLITE_PATH=/app/server/data/krikbuzz.sqlite

COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci --workspace=@krikbuzz/server --omit=dev && npm cache clean --force

COPY --from=builder /app/server/dist ./server/dist

RUN mkdir -p /app/server/data

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/dist/index.js"]
