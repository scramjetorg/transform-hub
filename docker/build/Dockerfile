FROM runtime AS tooling
USER root
ARG VARIANT
RUN if [ "$VARIANT" = alpine ]; then apk add --no-cache python3 make g++ git; else apt-get update && apt-get install -y --no-install-recommends python3 make g++ git && rm -rf /var/lib/apt/lists/*; fi
WORKDIR /workspace
COPY . .
RUN npm ci --ignore-scripts --include=dev
RUN --mount=type=bind,from=candidate,source=.,target=/candidate,ro \
    node scripts/docker-package-export.js --bundle-dir /candidate --output-root /out --variant "$VARIANT"

FROM scratch AS export
COPY --from=tooling /out/ /
