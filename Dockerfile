# Stage 1: Build
FROM node:26.15.1-alpine AS builder

WORKDIR /app

RUN npm install -g pnpm

COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm run build
RUN CI=true pnpm prune --prod

# Stage 2: Runner
FROM node:26.15.1-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV FITDRIFT_DB=/app/data/fitdrift.db

# s3cmd do uploadu zdjęć na S3 (poświadczenia przez zmienne S3_* z .env)
RUN apk add --no-cache s3cmd

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
# skrypty do jednorazowego seedowania bazy (basic_foods: import-fdc + translate-fdc)
COPY --from=builder /app/scripts ./scripts

RUN mkdir -p /app/data && chown -R node:node /app/data

EXPOSE 3000

USER node

CMD ["node", "build/index.js"]
