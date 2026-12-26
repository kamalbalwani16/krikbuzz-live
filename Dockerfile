FROM node:24-slim AS builder
WORKDIR /app

COPY package.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/

RUN npm --prefix client install && npm --prefix server install

COPY client ./client
COPY server ./server

RUN npm --prefix client run build && npm --prefix server run build

FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3001
ENV SQLITE_PATH=/app/data/krikbuzz.db

COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/node_modules ./server/node_modules
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist

RUN mkdir -p /app/data
EXPOSE 3001
CMD ["node", "server/dist/index.js"]
