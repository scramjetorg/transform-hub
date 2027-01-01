# Declarative Transform Hub

Choose an operator-supplied verified IaC candidate digest for `linux/amd64`.
Debian is the default; Debian slim and Alpine are separate variants. No
candidate repository or stable availability is assumed.

```sh
STH_IAC_IMAGE='<repository>@sha256:<verified-digest>'
docker pull --platform linux/amd64 "$STH_IAC_IMAGE"
docker run --rm --init --platform linux/amd64 \
  --mount "type=bind,src=$PWD/sth.yaml,dst=/run/sth.yaml,readonly" \
  --mount "type=bind,src=$PWD/tls,dst=/run/tls,readonly" \
  -v scramjet-iac:/var/lib/scramjet "$STH_IAC_IMAGE" --config /run/sth.yaml
```

Create `sth.yaml` using the [blank Hub TLS example](https://github.com/scramjetorg/transform-hub/blob/devel/docker/sth/README.md)
and add `identifyExisting: true`, `sequencesRoot: /opt/sequence-store`, and
`startupConfig: /etc/scramjet/startup-config.yaml`. This starts the empty
manifest, not an externally reachable control service.
Supply the configured runtime TLS identity and client-auth CA; files must be
readable by UID 10001. No host ports are published; opt in only after configuring
the advertised URL and matching certificate, for example `-p 127.0.0.1:2444:2444`.

This image inherits the matching blank Hub and defaults to `/etc/scramjet/sth.yaml`
and an empty startup manifest. To build a Hub with your own sequences, set
`STH_IAC_IMAGE` to the IaC image reference:

```dockerfile
ARG STH_IAC_IMAGE
FROM ${STH_IAC_IMAGE}
COPY sth.yaml startup-config.yaml /etc/scramjet/
COPY packaged/my-sequence/ /opt/sequence-store/my-sequence/
```

Use the verified IaC digest of the same variant throughout your build and
deployment. For the `my-sequence` stored directory above, an example
`startup-config.yaml` is:

```yaml
sequences:
  - id: my-sequence
    sequenceName: my-sequence
    instanceName: my-sequence-prod
    required: true
    restartLimit: 3
```

The copied `sth.yaml` must set `runtimeAdapter: process`, `identifyExisting: true`,
`sequencesRoot: /opt/sequence-store`, and
`startupConfig: /etc/scramjet/startup-config.yaml`. Build with
`docker build --build-arg STH_IAC_IMAGE="$STH_IAC_IMAGE" -t my-hub:local .`.

Provide a normal stored Node sequence and a matching startup manifest; configure
writable state and file permissions for UID 10001. Do not embed credentials.
The seeded config keeps legacy HTTP on loopback and enables direct mTLS control
ingress on 2444. Its advertised loopback URL is not externally reachable by
assumption: configure `verser2.controlIngress.host.publicUrl` for your actual
hostname and provide matching runtime-mounted TLS credentials and client-auth
CA as shown in `docker/sth/README.md`. Preserve `startupConfig` when replacing
the IaC config. Port 8000 is lower-security legacy HTTP for local development
only. See `docker/sth/README.md` for process-adapter limitations.
See [startup configuration](https://github.com/scramjetorg/transform-hub/blob/devel/docs-source/transform-hub/configuration.md)
and the [blank Hub](https://github.com/scramjetorg/transform-hub/blob/devel/docker/sth/README.md).
