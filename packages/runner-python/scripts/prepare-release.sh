#!/usr/bin/env bash
set -euo pipefail

PACKAGE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAGING="$(mktemp -d "${PACKAGE_DIR}/.release-python-XXXXXX")"
cleanup() { rm -rf "${STAGING}"; }
trap cleanup EXIT

# install-deps expects a package-relative target. Never merge with the dev tree.
bash "${PACKAGE_DIR}/scripts/install-deps.sh" --target "$(basename "${STAGING}")/vendor"
if [[ -L "${PACKAGE_DIR}/__pypackages__" ]]; then
    echo "Refusing to replace symlinked __pypackages__" >&2
    exit 1
fi
if [[ -e "${PACKAGE_DIR}/__pypackages__" ]]; then
    mv "${PACKAGE_DIR}/__pypackages__" "${STAGING}/previous"
fi
if ! mv "${STAGING}/vendor" "${PACKAGE_DIR}/__pypackages__"; then
    if [[ -e "${STAGING}/previous" ]]; then
        if ! mv "${STAGING}/previous" "${PACKAGE_DIR}/__pypackages__"; then
            trap - EXIT
            echo "Could not restore previous vendor; preserved at ${STAGING}/previous" >&2
        fi
    fi
    exit 1
fi
