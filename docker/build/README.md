# Candidate package export

The scratch export is not an application image. Each linux/amd64 variant contains
independent production roots `si`, `multi-manager`, and `sth`, including their
generated manifests, locks, `node_modules/.bin`, notices and build metadata. Use
only with its matching Debian, Debian slim, or Alpine (musl) runtime; native
modules are not interchangeable. No workspace or compiler belongs in the export.

Each root is derived after lock audit and a full `npm ci` installation inspection.
Derivation version 1 records exact excluded root-relative paths in
`docker-build-metadata.json`: `tarballs/` for every variant, and, for Alpine,
`__pypackages__/` under each audited installed `@scramjet/runner-python` location,
including nested or aliased locations. The npm package and its other files remain.
Debian variants retain those Python files. This is not a Python support claim.

The relative `file:tarballs/...` paths in the frozen lock and manifest are retained,
but the export is not a self-contained npm replay bundle. To replay, use a fresh
directory on the matching target, copy its `package.json` and `package-lock.json`,
verify the original external immutable candidate bundle against its recorded bundle
checksums and candidate identities, and reconstruct `tarballs/` from that verified
bundle using the recorded candidate filenames and integrities. Run the recorded npm
version with `npm ci --omit=dev --ignore-scripts --strict-peer-deps`; do not run
`npm install` or regenerate the lock. The replay restores the full installation;
apply the recorded derivation exclusions afterwards to reproduce the exported payload.

After staging a verified release-format npm bundle and landing the package-export
resolver, from the repository root run:

```sh
CANDIDATE=/absolute/path/to/verified-bundle docker buildx bake -f docker/docker-bake.hcl --print
CANDIDATE=/absolute/path/to/verified-bundle docker buildx bake -f docker/docker-bake.hcl debian
```

Use `debian-slim`, `alpine`, or `matrix` instead of `debian`. The default group
is Debian. These builds do not push. `CANDIDATE` is a named context mounted only
during resolution, not copied into the export. CI can override `HUB_DEBIAN`,
`HUB_DEBIAN_SLIM`, or `HUB_ALPINE` with a `docker-image://repository@sha256:...`
reference to the corresponding tested blank Hub when constructing IaC.

These are candidate recipes, not verified or published image references.
