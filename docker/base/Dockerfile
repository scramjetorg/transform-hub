FROM node:22-bookworm@sha256:43ec2f95b8038531965a53e6f0ac513eaf732ca2e94684e3f68f8720884201a7 AS node-debian
FROM node:22-alpine3.23@sha256:7ee381e2296c8edb56698bb4f14563880e8c3562d91564c085b334c1e1106faf AS node-alpine

FROM debian:bookworm@sha256:33fc44453a598baa52b37ff6508fda79efcf6a2accca7c211eb59251ced5c300 AS debian
COPY --from=node-debian /usr/local/bin/node /usr/local/bin/node
COPY --from=node-debian /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 openssl tar && rm -rf /var/lib/apt/lists/* \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && groupadd -g 10001 scramjet && useradd -u 10001 -g 10001 -d /var/lib/scramjet -s /usr/sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production

FROM debian:bookworm-slim@sha256:89752e4ca018819124905ecbc6990f385c0e2aab3b7cf7ccb104d7ad3fc5ab5b AS debian-slim
COPY --from=node-debian /usr/local/bin/node /usr/local/bin/node
COPY --from=node-debian /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 openssl tar && rm -rf /var/lib/apt/lists/* \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && groupadd -g 10001 scramjet && useradd -u 10001 -g 10001 -d /var/lib/scramjet -s /usr/sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production

FROM alpine:3.23@sha256:644c1ad8fc45cc581ab1b5ea7ec1bebc9b037fd4801ad697ca124deb3f9c9332 AS alpine
COPY --from=node-alpine /usr/local/bin/node /usr/local/bin/node
COPY --from=node-alpine /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN apk add --no-cache ca-certificates libstdc++ openssl tar \
    && ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
    && addgroup -g 10001 scramjet && adduser -D -H -u 10001 -G scramjet -h /var/lib/scramjet -s /sbin/nologin scramjet \
    && mkdir -p /var/lib/scramjet/sequences /var/lib/si /opt/sequence-store && chown -R 10001:10001 /var/lib/scramjet /var/lib/si /opt/sequence-store
ENV HOME=/var/lib/scramjet NODE_ENV=production
