# MultiManager

Candidate image, not yet published or runtime-verified. Runs as UID/GID 10001;
mount configuration and TLS material read-only and persist configured identity
state with matching ownership. REST defaults to 11000, Verser2 Host to 2443, and
control ingress to 2444 (disabled by default). No ports are published by the
image itself; configure authentication, TLS and listener bindings before use.

```sh
docker run --rm --init -p 127.0.0.1:11000:11000 \
  --mount "type=bind,src=$PWD/manager.json,dst=/etc/scramjet/manager.json,readonly" \
  -v scramjet-manager:/var/lib/scramjet "$MM_IMAGE" --config /etc/scramjet/manager.json
```

Managed operation requires real deployment-specific CPM and peer configuration;
REST availability alone does not demonstrate registration or routed requests.
