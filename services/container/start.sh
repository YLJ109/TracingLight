#!/bin/sh
set -eu
: "${JWT_SECRET:?Set JWT_SECRET in the container environment}"
if [ ! -s "$DATABASE_PATH" ]; then
  node --import tsx src/storage/database/seed.ts --if-missing --env-only
fi
exec node --import tsx src/server.ts
