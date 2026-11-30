# ---- dependencies ----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./

# Use the public tarballs for locked packages fetched through the JFrog mirror.
RUN sed -Ei 's|^([[:space:]]*"resolved": ")https://husqvarnadss\.jfrog\.io/artifactory/api/npm/npm/|\1https://registry.npmjs.org/|' package-lock.json \
    && npm ci --registry=https://registry.npmjs.org/

# ---- build ----
FROM deps AS build
COPY . .
COPY --from=deps /app/package-lock.json ./
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build && npm prune --omit=dev

# ---- runtime ----
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 DATABASE_PATH=/data/filewell.db
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/next.config.ts ./
COPY --from=build /app/scripts ./scripts
RUN mkdir -p /data
VOLUME ["/data"]
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0"]
