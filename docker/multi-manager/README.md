# MultiManager

The image runs as UID/GID 10001, binds legacy HTTP to container loopback,
and starts the embedded Manager `cpm-manager`. Its primary Verser2 listener is
2443. The image requires mTLS on that listener; supply a client-auth CA for
your clients. Mount TLS keys read-only, readable by UID 10001, and persist the
configured identity directory. No certificates are baked into the image.

For example, create `multi-manager.json` with a server certificate matching the
externally reachable DNS name. Replace the example public URL with your HTTPS
endpoint and provide the CA files for server trust and client authentication:

```json
{
  "server": { "apiHost": "127.0.0.1" },
  "manager": "cpm-manager",
  "s3": { "bucket": "/var/lib/scramjet/sequences" },
  "verser2": {
    "host": {
      "publicUrl": "https://manager.example.com:2443",
      "tls": {
        "certFile": "/run/tls/server.pem",
        "keyFile": "/run/tls/server-key.pem",
        "caFile": "/run/tls/ca.pem",
        "clientAuthCaFile": "/run/tls/client-ca.pem",
        "mtlsRequired": true
      }
    }
  }
}
```

Mount the config and credentials at runtime:

```sh
docker run --rm --init -p 2443:2443 \
  --mount "type=bind,src=$PWD/tls,dst=/run/tls,readonly" \
  --mount "type=bind,src=$PWD/multi-manager.json,dst=/run/config/multi-manager.json,readonly" \
  -v scramjet-manager:/var/lib/scramjet "$MM_IMAGE" \
  --config /run/config/multi-manager.json
```

The primary listener hosts the embedded Manager's `space` route, by default
`manager.cpm-manager.scramjet.internal`, not the MultiManager root `platform`
route. The separate root control ingress is disabled. Managed operation still
requires deployment-specific private CPM registration and peer configuration;
do not expose the legacy HTTP API for it. If replacing the default config or
Docker command, retain the loopback binding, Manager and mTLS settings.
