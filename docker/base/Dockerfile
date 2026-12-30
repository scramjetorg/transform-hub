FROM node:22-bookworm AS node-debian
FROM node:22-alpine3.23 AS node-alpine

FROM debian:bookworm AS debian
COPY --from=node-debian /usr/local/bin/node /usr/local/bin/node
COPY --from=node-debian /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 openssl tar && rm -rf /var/lib/apt/lists/* \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && groupadd -g 10001 scramjet && useradd -u 10001 -g 10001 -d /var/lib/scramjet -s /usr/sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production

FROM debian:bookworm-slim AS debian-slim
COPY --from=node-debian /usr/local/bin/node /usr/local/bin/node
COPY --from=node-debian /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 openssl tar && rm -rf /var/lib/apt/lists/* \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && groupadd -g 10001 scramjet && useradd -u 10001 -g 10001 -d /var/lib/scramjet -s /usr/sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production

FROM alpine:3.23 AS alpine
COPY --from=node-alpine /usr/local/bin/node /usr/local/bin/node
COPY --from=node-alpine /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apk add --no-cache ca-certificates libstdc++ openssl tar \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && addgroup -g 10001 scramjet && adduser -D -H -u 10001 -G scramjet -h /var/lib/scramjet -s /sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production
