#!/bin/bash
# =============================================================================
# AI Job Search - Stop Script
# =============================================================================
# This script stops all running containers gracefully.
# Usage: ./stop.sh
# =============================================================================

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
# Main Script
# -----------------------------------------------------------------------------

print_header "AI Job Search - Stop Script"

# Navigate to script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

print_info "Working directory: $SCRIPT_DIR"

# Check if any containers are running
print_info "Checking for running containers..."

RUNNING_CONTAINERS=$(docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps -q 2>/dev/null | wc -l | tr -d ' ')

if [ "$RUNNING_CONTAINERS" -eq "0" ]; then
    print_warning "No containers are currently running."
    echo ""
    exit 0
fi

print_info "Found $RUNNING_CONTAINERS running container(s)"

# Show current status before stopping
print_header "Current Status"
docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps

# Stop containers gracefully
print_header "Stopping Containers"

print_info "Sending graceful shutdown signal..."
print_info "Timeout: 30 seconds per container"

docker-compose -f docker-compose.yml -f docker-compose.prod.yml down --timeout 30

print_success "All containers have been stopped"

# Verify all containers are stopped
print_header "Verification"

REMAINING=$(docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps -q 2>/dev/null | wc -l | tr -d ' ')

if [ "$REMAINING" -eq "0" ]; then
    print_success "All AI Job Search containers have been stopped successfully"
else
    print_warning "Some containers may still be running. Run 'docker ps' to check."
fi

echo ""
print_info "To start the services again, run: ./deploy.sh or ./update.sh"
echo ""
