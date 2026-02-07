#!/bin/bash
# =============================================================================
# AI Job Search - Update Script
# =============================================================================
# This script pulls the latest code from git and restarts the Docker containers.
# Usage: ./update.sh
# =============================================================================

set -e

# -----------------------------------------------------------------------------
# Color Definitions
# -----------------------------------------------------------------------------
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# -----------------------------------------------------------------------------
# Helper Functions
# -----------------------------------------------------------------------------
print_header() {
    echo -e "\n${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo -e "${CYAN}  $1${NC}"
    echo -e "${BLUE}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}\n"
}

print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

print_info() {
    echo -e "${BLUE}ℹ $1${NC}"
}

# -----------------------------------------------------------------------------
# Error Handler
# -----------------------------------------------------------------------------
handle_error() {
    print_error "An error occurred on line $1"
    print_error "Update failed. Please check the error message above."
    exit 1
}

trap 'handle_error $LINENO' ERR

# -----------------------------------------------------------------------------
# Main Script
# -----------------------------------------------------------------------------

print_header "AI Job Search - Update Script"

# Navigate to script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

print_info "Working directory: $SCRIPT_DIR"

# Step 1: Pull latest code from git
print_header "Step 1: Pulling Latest Code"

if [ -d ".git" ]; then
    print_info "Fetching latest changes from remote..."
    git fetch --all
    
    # Check if there are any changes
    LOCAL=$(git rev-parse HEAD)
    REMOTE=$(git rev-parse @{u} 2>/dev/null || echo "$LOCAL")
    
    if [ "$LOCAL" = "$REMOTE" ]; then
        print_warning "Already up to date. Continuing with rebuild anyway..."
    else
        print_info "Pulling latest changes..."
        git pull
        print_success "Code updated successfully"
    fi
else
    print_warning "Not a git repository. Skipping git pull..."
fi

# Step 2: Stop running containers
print_header "Step 2: Stopping Running Containers"

print_info "Stopping containers gracefully..."
docker-compose -f docker-compose.yml -f docker-compose.prod.yml down --timeout 30 || true
print_success "Containers stopped"

# Step 3: Rebuild containers
print_header "Step 3: Rebuilding Containers"

print_info "Building containers with latest code..."
docker-compose -f docker-compose.yml -f docker-compose.prod.yml build --no-cache
print_success "Containers rebuilt successfully"

# Step 4: Start containers
print_header "Step 4: Starting Containers"

print_info "Starting production containers..."
docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d
print_success "Containers started"

# Step 5: Wait for services to be healthy
print_header "Step 5: Checking Service Health"

print_info "Waiting for services to become healthy..."
sleep 5

# Check backend health
RETRIES=12
COUNT=0
while [ $COUNT -lt $RETRIES ]; do
    if docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps | grep -q "healthy"; then
        print_success "Services are healthy"
        break
    fi
    COUNT=$((COUNT + 1))
    if [ $COUNT -lt $RETRIES ]; then
        print_info "Waiting for services... (attempt $COUNT/$RETRIES)"
        sleep 5
    fi
done

if [ $COUNT -eq $RETRIES ]; then
    print_warning "Health check timeout. Services may still be starting..."
fi

# Step 6: Show status
print_header "Deployment Status"

docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps

echo ""
print_header "Update Complete"
print_success "AI Job Search has been updated and restarted!"
print_info "Backend API: http://localhost:${BACKEND_PORT:-3000}"
print_info "Frontend:    http://localhost:${FRONTEND_PORT:-80}"
echo ""
