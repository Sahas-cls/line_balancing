# LineIQ web (React + Vite), served by nginx, which also forwards /api to the API container.
# Build from the repository root:
#   docker build -f web/Dockerfile -t lineiq-web .

# ---------- build: type-check and bundle ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace web --include-workspace-root=false
COPY web/ web/
RUN npm run build --workspace web

# ---------- runtime: static files on nginx ----------
FROM nginx:1.27-alpine AS runtime
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
