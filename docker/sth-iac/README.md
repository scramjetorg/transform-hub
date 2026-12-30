# Declarative Transform Hub

Candidate image, not yet published or runtime-verified. This inherits the exact
matching blank Hub and defaults to `/etc/scramjet/sth.yaml` and an empty startup
manifest. For a custom process-adapter Hub, use a verified IaC image digest:

```dockerfile
ARG STH_IAC_IMAGE
FROM ${STH_IAC_IMAGE}
COPY sth.yaml startup-config.yaml /etc/scramjet/
COPY packaged/my-sequence/ /opt/sequence-store/my-sequence/
```

Provide a normal stored Node sequence and a matching startup manifest; configure
writable state and file permissions for UID 10001. Do not embed credentials.
REST listens on 8000 in the seeded config; publish only the interfaces you need.
See `docker/sth/README.md` for the blank Hub and process-adapter limitations.
