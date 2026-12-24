# The backend image. Build from the repository root; settings are in compose.yaml.
# The digest is the one in node.ref: server/test/image.test.ts keeps them equal.
# BASE can name the same image from another registry (scripts/pull-image.sh).
ARG BASE=base
FROM public.ecr.aws/docker/library/node@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base

FROM ${BASE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server --fetch-retries=5 --no-audit --no-fund
COPY packages/core/src packages/core/src
COPY server/migrations server/migrations
COPY server/src server/src

FROM ${BASE}
ENV NODE_ENV=production
WORKDIR /app
# Owned by root, so the service cannot change its own code.
COPY --from=build /app ./
USER 1000:1000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=6s --start-period=30s --start-interval=1s \
    CMD ["node", "server/src/main.ts", "healthcheck"]
ENTRYPOINT ["node", "server/src/main.ts"]
CMD ["serve"]
