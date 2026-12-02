#!/bin/sh
# One-shot bucket setup, run by the `storage-init` compose service.
# Every step is idempotent, so it is safe to run on each `docker compose up`.
set -eu

export RC_CONFIG_DIR=/tmp/rc
export RC_HOST_local="http://${S3_ACCESS_KEY}:${S3_SECRET_KEY}@storage:9000"

rc bucket create local/tuval-public --ignore-existing
rc bucket create local/tuval-private --ignore-existing

# Anonymous GetObject on the public bucket only: no listing, no writes.
rc bucket anonymous set-json /init/public-read-policy.json local/tuval-public

# Lets the web origin upload to the private bucket with presigned PUT URLs (a phone
# rehearsal, docker-compose.phone.yml, allows any origin on the local network).
rc bucket cors set local/tuval-private "${STORAGE_CORS_FILE:-/init/private-cors.xml}"

echo "storage-init: buckets ready"
