# Declarative Transform Hub

This image inherits the matching blank Hub and defaults to `/etc/scramjet/sth.yaml`
and an empty startup manifest. To build a Hub with your own sequences, set
`STH_IAC_IMAGE` to the IaC image reference:

```dockerfile
ARG STH_IAC_IMAGE
FROM ${STH_IAC_IMAGE}
COPY sth.yaml startup-config.yaml /etc/scramjet/
COPY packaged/my-sequence/ /opt/sequence-store/my-sequence/
```

Provide a normal stored Node sequence and a matching startup manifest; configure
writable state and file permissions for UID 10001. Do not embed credentials.
The seeded config keeps legacy HTTP on loopback and enables direct mTLS control
ingress on 2444. Its advertised loopback URL is not externally reachable by
assumption: configure `verser2.controlIngress.host.publicUrl` for your actual
hostname and provide matching runtime-mounted TLS credentials and client-auth
CA as shown in `docker/sth/README.md`. Preserve `startupConfig` when replacing
the IaC config. Port 8000 is lower-security legacy HTTP for local development
only. See `docker/sth/README.md` for process-adapter limitations.
