# Blank Transform Hub

Select an operator-supplied, verified candidate digest for this application;
no registry reference or stable release is assumed here. Candidates target
`linux/amd64`: Debian is the default, with separate Debian slim and Alpine
variants. Use the digest of the intended variant.

```sh
HUB_IMAGE='<repository>@sha256:<verified-digest>'
docker pull --platform linux/amd64 "$HUB_IMAGE"
```

The blank Hub runs as UID/GID 10001 with the process adapter and no startup
manifest. Node process sequences are the initial target; Python and Bun are not
supported by this image. Persist `/var/lib/scramjet` with suitable ownership.
No Docker socket is required for the process adapter.

The default config binds legacy HTTP to container loopback and enables the direct
Verser2 mTLS control ingress on 0.0.0.0:2444. The advertised URL defaults to
loopback and is **not** assumed reachable externally. Supply an operator config
with the actual externally reachable DNS name and a matching certificate. For
example, `hub.yaml` (replace the hostname and provision the files):

```yaml
runtimeAdapter: process
host:
  hostname: 127.0.0.1
verser2:
  controlIngress:
    enabled: true
    caFile: /run/tls/server-ca.pem
    host:
      bindHost: 0.0.0.0
      bindPort: 2444
      publicUrl: https://hub.example.com:2444
      tls:
        certFile: /run/tls/server.pem
        keyFile: /run/tls/server-key.pem
        clientAuthCaFile: /run/tls/client-ca.pem
        mtlsRequired: true
```

```sh
docker run --rm --init --platform linux/amd64 -p 127.0.0.1:2444:2444 \
  --mount "type=bind,src=$PWD/hub.yaml,dst=/run/hub.yaml,readonly" \
  --mount "type=bind,src=$PWD/tls,dst=/run/tls,readonly" \
  -v scramjet-hub:/var/lib/scramjet "$HUB_IMAGE" --config /run/hub.yaml
```

Mount credentials read-only and readable by UID 10001; never embed them in an
image. Configure upstream Manager/CPM registration separately over private
network paths. The direct Hub route defaults to
`sth.default.control.scramjet.internal`. Port 8000 is lower-security legacy
HTTP for local development only, not the public control interface. See
`docker/sth-iac/README.md` for declarative startup.
The `-p` above is an explicit host-loopback opt-in; omit it if clients use a
private Docker network. See [Hub configuration](https://github.com/scramjetorg/transform-hub/blob/devel/docs-source/transform-hub/configuration.md)
and [IaC image](https://github.com/scramjetorg/transform-hub/blob/devel/docker/sth-iac/README.md).
