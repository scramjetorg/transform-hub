# MultiManager

Choose the operator-supplied verified digest for this application and desired
`linux/amd64` variant. Debian is the default; Debian slim and Alpine are separate
variants. No candidate repository or stable availability is assumed.

```sh
MM_IMAGE='<repository>@sha256:<verified-digest>'
docker pull --platform linux/amd64 "$MM_IMAGE"
```

The image runs as UID/GID 10001, binds legacy HTTP to container loopback,
and starts the embedded Manager `cpm-manager`. Its primary Verser2 listener is
2443. The image requires mTLS on that listener; supply a client-auth CA for
your clients. Mount TLS keys read-only, readable by UID 10001, and persist the
configured identity directory. No certificates are baked into the image.
The server private key must be a regular file readable by UID 10001 with mode
exactly 0600 (normally owned by UID 10001).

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
docker run --rm --init --platform linux/amd64 -p 127.0.0.1:2443:2443 \
  --mount "type=bind,src=$PWD/tls,dst=/run/tls,readonly" \
  --mount "type=bind,src=$PWD/multi-manager.json,dst=/run/config/multi-manager.json,readonly" \
  -v scramjet-manager:/var/lib/scramjet "$MM_IMAGE" \
  --config /run/config/multi-manager.json
```

The primary listener hosts the embedded Manager's `space` route, by default
`manager.cpm-manager.scramjet.internal`, not the MultiManager root `platform`
route. The separate root control ingress is disabled. Native Verser2 attachment
requires the reachable Manager Verser2 endpoint, peer configuration and trust;
it does not require legacy CPM registration or a legacy CPM URL. Deployments
that use legacy CPM registration need a separate, privately reachable CPM
endpoint and deployment-specific configuration. Do not expose the legacy HTTP
API for registration. If replacing the default config or Docker command, retain
the loopback binding, Manager and mTLS settings.
The host-loopback port mapping is optional; omit it for network-only access.
See [connecting Hubs](https://github.com/scramjetorg/transform-hub/blob/devel/docs-source/manager/connecting-hubs.md)
and [managed deployment](https://github.com/scramjetorg/transform-hub/blob/devel/docs-source/deployment/managed-compose.md).
