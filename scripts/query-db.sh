#!/bin/bash

# Supabase Database Query Helper Script
# This script helps you query the Supabase database using psql

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}Supabase Database Query Helper${NC}"
echo "================================="

# Check if .env.local exists
if [ ! -f .env.local ]; then
    echo -e "${RED}Error: .env.local file not found${NC}"
    echo "Please ensure you have a .env.local file with your Supabase configuration"
    exit 1
fi

# Load environment variables
source .env.local

# Extract database URL components
if [ -z "$NEXT_PUBLIC_SUPABASE_URL" ]; then
    echo -e "${RED}Error: NEXT_PUBLIC_SUPABASE_URL not found in .env.local${NC}"
    exit 1
fi

# Extract project ref from Supabase URL
PROJECT_REF=$(echo $NEXT_PUBLIC_SUPABASE_URL | sed -n 's/https:\/\/\([^.]*\).supabase.co/\1/p')

if [ -z "$PROJECT_REF" ]; then
    echo -e "${RED}Error: Could not extract project reference from Supabase URL${NC}"
    exit 1
fi

# Construct database URL
DB_HOST="db.${PROJECT_REF}.supabase.co"
DB_NAME="postgres"
DB_USER="postgres"
DB_PORT="5432"

echo -e "${YELLOW}Database Connection Info:${NC}"
echo "Host: $DB_HOST"
echo "Database: $DB_NAME"
echo "User: $DB_USER"
echo "Port: $DB_PORT"
echo ""

# Get database password from environment
DB_PASSWORD="${SUPABASE_DB_PASSWORD}"

if [ -z "$DB_PASSWORD" ]; then
    echo -e "${RED}Error: SUPABASE_DB_PASSWORD not found in .env.local${NC}"
    echo "Please add SUPABASE_DB_PASSWORD to your .env.local file"
    exit 1
fi

# Function to connect to database
connect_db() {
    echo -e "${GREEN}Connecting to Supabase database...${NC}"
    PGPASSWORD="$DB_PASSWORD" psql "postgresql://${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_NAME}"
}

# Function to run a query
run_query() {
    local query="$1"
    echo -e "${GREEN}Running query...${NC}"
    PGPASSWORD="$DB_PASSWORD" psql "postgresql://${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_NAME}" -c "$query"
}

# Main menu
if [ $# -eq 0 ]; then
    echo "Usage:"
    echo "  ./scripts/query-db.sh                    # Interactive psql session"
    echo "  ./scripts/query-db.sh -q \"SELECT ...\"   # Run a specific query"
    echo ""
    read -p "Connect to database now? (y/n): " -n 1 -r
    echo ""
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        connect_db
    fi
elif [ "$1" == "-q" ] && [ -n "$2" ]; then
    run_query "$2"
else
    echo -e "${RED}Invalid arguments${NC}"
    echo "Usage: ./scripts/query-db.sh -q \"SELECT ...\""
fi
