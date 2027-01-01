#!/usr/bin/env bash

set -e

DIR=$(cd $(dirname $0) && echo $PWD) # return absolute path of the script
IMAGE_CONFIG_JSON=(
  "${DIR}/../packages/config/src/sth/image-config.ts"
  "${DIR}/../packages/config/dist/sth/image-config.js"
)
CURR_VER=$(jq -r .version < ${DIR}/../package.json) # current release
NEW_VER=$(npx semver -i ${VERSION_LEVEL:-prerelease} ${CURR_VER}) # new release

echo "Checking image-config.json files.."
for i in "${IMAGE_CONFIG_JSON[@]}"
do
  if test -f "$i"; then
    echo -n "${i}: ${CURR_VER} -> ${NEW_VER}"
    sed -i "s|${CURR_VER}|${NEW_VER}|" "${i}" && echo "  ..done"
  else
    echo "${i}: ..skip"
  fi
done
