# VoltQuest web client.
# The production bundle is built inside this image from the checked-out source, so a deploy can
# never serve a stale `frontend/dist` left on the host. Build context is the REPO ROOT:
#   docker build -f frontend/Dockerfile -t voltquest-web .

FROM node:22-alpine AS build
WORKDIR /repo
# Dependencies first so the layer cache survives source-only changes.
COPY frontend/package.json frontend/package-lock.json ./frontend/
RUN cd frontend && npm ci
COPY frontend ./frontend
# vite.config.js reads ../content for the course catalog, sitemap and prerendered metadata.
COPY content ./content
RUN cd frontend && npm run build

FROM nginx:1.27-alpine AS runtime

COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/frontend/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=4s --start-period=5s --retries=5 \
    CMD ["wget", "--spider", "-q", "http://127.0.0.1/"]

CMD ["nginx", "-g", "daemon off;"]
