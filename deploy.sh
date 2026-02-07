#!/bin/bash
# =============================================================================
# AI Job Search - Deployment Script
# =============================================================================
# This script sets up and deploys the AI Job Search application in production.
# Usage: ./deploy.sh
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
MAGENTA='\033[0;35m'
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

print_step() {
    echo -e "${MAGENTA}→ $1${NC}"
}

# -----------------------------------------------------------------------------
# Error Handler
# -----------------------------------------------------------------------------
handle_error() {
    print_error "An error occurred on line $1"
    print_error "Deployment failed. Please check the error message above."
    exit 1
}

trap 'handle_error $LINENO' ERR

# -----------------------------------------------------------------------------
# Prerequisite Checks
# -----------------------------------------------------------------------------
check_prerequisites() {
    print_header "Step 1: Checking Prerequisites"
    
    # Check Docker
    print_step "Checking Docker installation..."
    if command -v docker &> /dev/null; then
        DOCKER_VERSION=$(docker --version | cut -d ' ' -f3 | tr -d ',')
        print_success "Docker is installed (version: $DOCKER_VERSION)"
    else
        print_error "Docker is not installed!"
        print_info "Please install Docker: https://docs.docker.com/get-docker/"
        exit 1
    fi
    
    # Check if Docker daemon is running
    print_step "Checking Docker daemon..."
    if docker info &> /dev/null; then
        print_success "Docker daemon is running"
    else
        print_error "Docker daemon is not running!"
        print_info "Please start Docker and try again."
        exit 1
    fi
    
    # Check Docker Compose
    print_step "Checking Docker Compose installation..."
    if docker compose version &> /dev/null; then
        COMPOSE_VERSION=$(docker compose version --short 2>/dev/null || docker compose version | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
        print_success "Docker Compose is installed (version: $COMPOSE_VERSION)"
    elif command -v docker-compose &> /dev/null; then
        COMPOSE_VERSION=$(docker-compose --version | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)
        print_success "Docker Compose (standalone) is installed (version: $COMPOSE_VERSION)"
    else
        print_error "Docker Compose is not installed!"
        print_info "Please install Docker Compose: https://docs.docker.com/compose/install/"
        exit 1
    fi
    
    # Check for required files
    print_step "Checking required files..."
    
    if [ ! -f "docker-compose.yml" ]; then
        print_error "docker-compose.yml not found!"
        exit 1
    fi
    print_success "docker-compose.yml found"
    
    if [ ! -f "docker-compose.prod.yml" ]; then
        print_error "docker-compose.prod.yml not found!"
        exit 1
    fi
    print_success "docker-compose.prod.yml found"
    
    if [ ! -f "Dockerfile" ]; then
        print_error "Dockerfile not found!"
        exit 1
    fi
    print_success "Dockerfile found"
}

# -----------------------------------------------------------------------------
# Environment Setup
# -----------------------------------------------------------------------------
setup_environment() {
    print_header "Step 2: Setting Up Environment"
    
    # Check for .env file
    print_step "Checking environment configuration..."
    if [ ! -f ".env" ]; then
        if [ -f ".env.example" ]; then
            print_warning ".env file not found. Creating from .env.example..."
            cp .env.example .env
            print_success ".env file created from .env.example"
            print_warning "Please review and update .env with your production values!"
            echo ""
            read -p "Press Enter to continue after reviewing .env, or Ctrl+C to abort..."
        else
            print_error ".env file not found and no .env.example available!"
            print_info "Please create a .env file with the required configuration."
            exit 1
        fi
    else
        print_success ".env file found"
    fi
    
    # Create data directory for production volume (if on Linux)
    print_step "Setting up production data directory..."
    if [ "$(uname)" = "Linux" ]; then
        if [ ! -d "/var/lib/ai-job-search/data" ]; then
            print_info "Creating production data directory..."
            sudo mkdir -p /var/lib/ai-job-search/data
            sudo chown -R $(id -u):$(id -g) /var/lib/ai-job-search
            print_success "Production data directory created"
        else
            print_success "Production data directory already exists"
        fi
    else
        print_info "Non-Linux system detected. Using Docker managed volumes."
    fi
}

# -----------------------------------------------------------------------------
# Build and Deploy
# -----------------------------------------------------------------------------
build_and_deploy() {
    print_header "Step 3: Building Docker Images"
    
    print_step "Building production images..."
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml build --no-cache
    print_success "Docker images built successfully"
    
    print_header "Step 4: Starting Services"
    
    # Stop any existing containers
    print_step "Stopping any existing containers..."
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml down --timeout 30 2>/dev/null || true
    
    print_step "Starting production containers..."
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml up -d
    print_success "Containers started"
    
    # Database migrations are handled automatically by docker-entrypoint.sh
    print_info "Database migrations will be applied automatically by the entrypoint script"
}

# -----------------------------------------------------------------------------
# Health Check
# -----------------------------------------------------------------------------
check_health() {
    print_header "Step 5: Verifying Deployment"
    
    print_step "Waiting for services to start..."
    sleep 10
    
    # Wait for backend to be healthy
    print_step "Checking backend health..."
    RETRIES=24
    COUNT=0
    BACKEND_HEALTHY=false
    
    while [ $COUNT -lt $RETRIES ]; do
        BACKEND_STATUS=$(docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps backend --format json 2>/dev/null | grep -o '"Health":"[^"]*"' | cut -d'"' -f4 || echo "unknown")
        
        if [ "$BACKEND_STATUS" = "healthy" ]; then
            print_success "Backend is healthy"
            BACKEND_HEALTHY=true
            break
        fi
        
        COUNT=$((COUNT + 1))
        if [ $COUNT -lt $RETRIES ]; then
            print_info "Backend status: $BACKEND_STATUS (attempt $COUNT/$RETRIES)"
            sleep 5
        fi
    done
    
    if [ "$BACKEND_HEALTHY" = false ]; then
        print_warning "Backend health check timeout. Checking logs..."
        docker-compose -f docker-compose.yml -f docker-compose.prod.yml logs --tail=20 backend
    fi
    
    # Check frontend
    print_step "Checking frontend health..."
    COUNT=0
    FRONTEND_HEALTHY=false
    
    while [ $COUNT -lt $RETRIES ]; do
        FRONTEND_STATUS=$(docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps frontend --format json 2>/dev/null | grep -o '"Health":"[^"]*"' | cut -d'"' -f4 || echo "unknown")
        
        if [ "$FRONTEND_STATUS" = "healthy" ]; then
            print_success "Frontend is healthy"
            FRONTEND_HEALTHY=true
            break
        fi
        
        COUNT=$((COUNT + 1))
        if [ $COUNT -lt $RETRIES ]; then
            print_info "Frontend status: $FRONTEND_STATUS (attempt $COUNT/$RETRIES)"
            sleep 5
        fi
    done
    
    if [ "$FRONTEND_HEALTHY" = false ]; then
        print_warning "Frontend health check timeout. It may still be starting..."
    fi
}

# -----------------------------------------------------------------------------
# Show Status
# -----------------------------------------------------------------------------
show_status() {
    print_header "Deployment Status"
    
    docker-compose -f docker-compose.yml -f docker-compose.prod.yml ps
    
    echo ""
    print_header "Deployment Complete!"
    
    # Load env vars for port info
    if [ -f ".env" ]; then
        source .env 2>/dev/null || true
    fi
    
    print_success "AI Job Search has been deployed successfully!"
    echo ""
    print_info "Access your application:"
    print_info "  Frontend:    http://localhost:${FRONTEND_PORT:-80}"
    print_info "  Backend API: http://localhost:${BACKEND_PORT:-3000}"
    print_info "  Health:      http://localhost:${BACKEND_PORT:-3000}/health"
    echo ""
    print_info "Useful commands:"
    print_info "  View logs:     docker-compose -f docker-compose.yml -f docker-compose.prod.yml logs -f"
    print_info "  Stop services: ./stop.sh"
    print_info "  Update:        ./update.sh"
    echo ""
}

# -----------------------------------------------------------------------------
# Main Script
# -----------------------------------------------------------------------------

print_header "AI Job Search - Production Deployment"

# Navigate to script directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

print_info "Working directory: $SCRIPT_DIR"

# Run deployment steps
check_prerequisites
setup_environment
build_and_deploy
check_health
show_status
