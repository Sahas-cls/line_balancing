# LineIQ API (Express + Prisma). Build from the repository root:
#   docker build -f api/Dockerfile -t lineiq-api .
# The root is the context because npm workspaces share one package-lock.json.

# ---------- build: compile TypeScript ----------
FROM node:22-bookworm-slim AS build
# Prisma's query engine needs OpenSSL, which the slim image leaves out.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --include-workspace-root=false
COPY api/ api/
RUN cd api && npx prisma generate && npm run build

# ---------- runtime: production dependencies + compiled code ----------
FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --include-workspace-root=false --omit=dev && npm cache clean --force
COPY api/prisma api/prisma
RUN cd api && npx prisma generate
COPY --from=build /app/api/dist api/dist

WORKDIR /app/api
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply pending migrations, then start. Safe to run on every start: deploy only applies what is missing.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/index.js"]
