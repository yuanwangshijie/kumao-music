FROM node:22-alpine AS builder

WORKDIR /app

# kugoumusicapi 通过 GitHub 安装，需要 git；强制 SSH 地址走 HTTPS，避免容器内没有 SSH key
RUN apk add --no-cache git \
  && git config --global url."https://github.com/".insteadOf "git@github.com:"

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run check && npm prune --omit=dev

FROM node:22-alpine

RUN apk add --no-cache nginx supervisor

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY server.cjs ./
COPY server ./server
COPY docker/nginx.conf /etc/nginx/http.d/default.conf
COPY docker/security-headers.conf /etc/nginx/security-headers.conf
COPY docker/supervisord.conf /etc/supervisord.conf

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1

CMD ["supervisord", "-c", "/etc/supervisord.conf"]
