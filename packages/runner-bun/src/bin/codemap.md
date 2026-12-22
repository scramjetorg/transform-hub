# packages/runner-bun/src/bin/

## Responsibility

The Bun entrypoint validates Bun 1.4.2+, boot config, and required host channels, then calls the shared runner-node bootstrap in-process. Sequence author code runs in Bun; there is no Node sequence child or fallback. The outer runner remains Node-based.

## Flow and integration

The entrypoint clears legacy sequence environment variables and provides Bun-specific fd4/fd5 streams to the shared bootstrap. It preserves the hosted lifecycle, monitoring, and error protocol; direct/headless execution is not supported. See [the package map](../../codemap.md).
