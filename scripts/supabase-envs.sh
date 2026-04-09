#!/bin/bash
# Supabase environment configuration
# Edit this file with your Supabase project refs and pooler hosts.
# Used by apply-migrations.sh to connect to the correct database.
#
# To find your project ref: Supabase Dashboard → Project Settings → General → Reference ID
# To find your pooler host: Supabase Dashboard → Project Settings → Database → Connection Pooler

case "$1" in
  dev)
    PROJECT_REF="__DEV_PROJECT_REF__"
    POOLER_HOST="__DEV_POOLER_HOST__"
    ;;
  staging)
    PROJECT_REF="__STAGING_PROJECT_REF__"
    POOLER_HOST="__STAGING_POOLER_HOST__"
    ;;
  prod)
    PROJECT_REF="__PROD_PROJECT_REF__"
    POOLER_HOST="__PROD_POOLER_HOST__"
    ;;
  *)
    echo "Usage: source supabase-envs.sh <dev|staging|prod>" >&2
    return 1 2>/dev/null || exit 1
    ;;
esac
