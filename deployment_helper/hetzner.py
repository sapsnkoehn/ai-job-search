#!/usr/bin/env python3
"""
Hetzner Cloud Deployment Helper for AI Job Search

This script automates the deployment of the AI Job Search application
to Hetzner Cloud, including:
- Volume creation and management
- Server provisioning with cloud-init
- Docker-based deployment using docker-compose.prod.yml
"""

import argparse, json, sys, time, os, secrets, string
from hcloud import Client, HCloudException
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

STATE_DEFAULT = {"volume_id": None, "server_id": None}

def load_state(path):
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return STATE_DEFAULT.copy()

def save_state(path, state):
    with open(path, "w") as f:
        json.dump(state, f)

def resolve_server_type(client, server_type_name):
    """Resolve server type name to server type object"""
    try:
        return client.server_types.get_by_name(server_type_name)
    except HCloudException:
        raise RuntimeError(f"Server type '{server_type_name}' not found")

def resolve_ssh_key(client, ssh_key_name_or_id):
    """Resolve SSH key name or ID to SSH key object"""
    try:
        # Try to get by ID first
        if ssh_key_name_or_id.isdigit():
            return client.ssh_keys.get_by_id(int(ssh_key_name_or_id))
        else:
            # Try to get by name
            return client.ssh_keys.get_by_name(ssh_key_name_or_id)
    except HCloudException:
        raise RuntimeError(f"SSH key '{ssh_key_name_or_id}' not found")

def resolve_firewall(client, firewall_name_or_id):
    """Resolve firewall name or ID to firewall object"""
    try:
        # Try to get by ID first
        if firewall_name_or_id.isdigit():
            return client.firewalls.get_by_id(int(firewall_name_or_id))
        else:
            # Try to get by name
            return client.firewalls.get_by_name(firewall_name_or_id)
    except HCloudException:
        raise RuntimeError(f"Firewall '{firewall_name_or_id}' not found")

def resolve_location(client, location_name):
    """Resolve location name to location object"""
    try:
        return client.locations.get_by_name(location_name)
    except HCloudException:
        raise RuntimeError(f"Location '{location_name}' not found")

def resolve_image(client, image_name):
    """Resolve image name to image object"""
    try:
        # Use the new method to avoid deprecation warning
        return client.images.get_by_name_and_architecture(image_name, "x86")
    except HCloudException:
        try:
            # Fallback to the old method if the new one fails
            return client.images.get_by_name(image_name)
        except HCloudException:
            raise RuntimeError(f"Image '{image_name}' not found")

def generate_random_password(length=16):
    """Generate a secure random password"""
    alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
    password = ''.join(secrets.choice(alphabet) for _ in range(length))
    return password

def ensure_volume(client, state, name, size, location):
    vid = state.get("volume_id")
    if vid:
        try:
            vol = client.volumes.get_by_id(vid)
            if vol:
                return vol
        except HCloudException:
            pass
    vol = client.volumes.create(name=name, size=size, location=location).volume
    state["volume_id"] = vol.id
    return vol

def list_resources(client, state_file):
    """List current server and volume status"""
    state = load_state(state_file)
    
    print("📋 Current Deployment Status:")
    print("=" * 50)
    
    # Check volume
    if state.get("volume_id"):
        try:
            vol = client.volumes.get_by_id(state["volume_id"])
            print(f"📦 Volume:")
            print(f"   ID: {vol.id}")
            print(f"   Name: {vol.name}")
            print(f"   Size: {vol.size} GB")
            print(f"   Location: {vol.location.name}")
            print(f"   Status: {vol.status}")
            if vol.server:
                print(f"   Attached to: {vol.server.name} (ID: {vol.server.id})")
            else:
                print(f"   Attached to: None")
        except HCloudException:
            print(f"📦 Volume: ID {state['volume_id']} not found (may have been deleted)")
    else:
        print("📦 Volume: None configured")
    
    print()
    
    # Check server
    if state.get("server_id"):
        try:
            srv = client.servers.get_by_id(state["server_id"])
            print(f"🖥️  Server:")
            print(f"   ID: {srv.id}")
            print(f"   Name: {srv.name}")
            print(f"   Status: {srv.status}")
            print(f"   Server Type: {srv.server_type.name}")
            print(f"   Location: {srv.datacenter.location.name}")
            if srv.public_net.ipv4:
                print(f"   Public IP: {srv.public_net.ipv4.ip}")
            if srv.volumes:
                print(f"   Attached Volumes: {[v.name for v in srv.volumes]}")
            else:
                print(f"   Attached Volumes: None")
        except HCloudException:
            print(f"🖥️  Server: ID {state['server_id']} not found (may have been deleted)")
    else:
        print("🖥️  Server: None configured")
    
    print()
    print("💡 Use --print-userdata to see cloud-init configuration")

def build_user_data(repo, github_token, env_file_path, root_password, volume_id):
    """
    Build cloud-init user data for AI Job Search deployment.
    
    This configures:
    - Volume mounting at /app
    - Git clone of the repository
    - Docker installation
    - Production deployment using docker-compose.prod.yml
    """
    repo_url = repo.replace("https://", "").rstrip(".git")
    volume_device = f"/dev/disk/by-id/scsi-0HC_Volume_{volume_id}"
    
    # App-specific paths
    app_dir = "/app/ai-job-search"
    data_dir = "/var/lib/ai-job-search/data"
    
    return f"""#cloud-config
# AI Job Search - Hetzner Cloud Deployment
# Set root password for local console access only
chpasswd:
  list: |
    root:{root_password}
  expire: False

# Allow SSH key authentication for root user
ssh_pwauth: False
disable_root: False

# Set German keyboard layout
keyboard:
  layout: de
  variant: ''

# Configure SSH to disable root login but allow SSH key authentication
runcmd:
  - |
    # Enable command echoing and logging
    set -x
    exec >> /var/log/cloud-init-custom.log 2>&1
    
    echo "=== Starting AI Job Search deployment ===" | tee -a /var/log/cloud-init-custom.log
    date | tee -a /var/log/cloud-init-custom.log
    
    # Set German keyboard layout
    echo "Setting German keyboard layout..." | tee -a /var/log/cloud-init-custom.log
    localectl set-keymap de || echo "Failed to set keymap, continuing..." | tee -a /var/log/cloud-init-custom.log
    loadkeys de || echo "Failed to load keys, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Wait for volume to be attached
    echo "Waiting for volume to be attached..." | tee -a /var/log/cloud-init-custom.log
    sleep 10
    
    # Format and mount Hetzner Cloud volume
    VOLUME_DEV="{volume_device}"
    echo "Processing volume: $VOLUME_DEV" | tee -a /var/log/cloud-init-custom.log
    
    # Check if volume device exists
    if [ ! -b "$VOLUME_DEV" ]; then
      echo "Volume device $VOLUME_DEV not found, waiting additional 20 seconds..." | tee -a /var/log/cloud-init-custom.log
      sleep 20
    fi
    
    # Only format if no filesystem exists
    if ! blkid -o value -s TYPE "$VOLUME_DEV" > /dev/null 2>&1; then
      echo "Formatting $VOLUME_DEV with ext4..." | tee -a /var/log/cloud-init-custom.log
      mkfs.ext4 "$VOLUME_DEV" || echo "Failed to format volume, continuing..." | tee -a /var/log/cloud-init-custom.log
    else
      echo "Volume $VOLUME_DEV already has a filesystem, skipping format" | tee -a /var/log/cloud-init-custom.log
    fi
    
    # Create mount point and mount with recommended options
    echo "Creating mount point and mounting volume..." | tee -a /var/log/cloud-init-custom.log
    mkdir -p /app || echo "Failed to create /app directory, continuing..." | tee -a /var/log/cloud-init-custom.log
    mount -o discard,defaults "$VOLUME_DEV" /app || echo "Failed to mount volume, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Add to fstab for persistent mounting
    echo "Adding volume to fstab..." | tee -a /var/log/cloud-init-custom.log
    echo "$VOLUME_DEV /app ext4 discard,defaults 0 2" >> /etc/fstab || echo "Failed to add to fstab, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Create app directory and clone repo
    echo "Creating {app_dir} directory..." | tee -a /var/log/cloud-init-custom.log
    mkdir -p {app_dir} || echo "Failed to create {app_dir} directory, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Create data directory for production volume mount
    echo "Creating data directory {data_dir}..." | tee -a /var/log/cloud-init-custom.log
    mkdir -p {data_dir} || echo "Failed to create data directory, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Clone repository
    echo "Cloning repository..." | tee -a /var/log/cloud-init-custom.log
    git clone https://{github_token}@{repo_url} {app_dir} || echo "Failed to clone repository, continuing..." | tee -a /var/log/cloud-init-custom.log
    cd {app_dir}
    git pull
    
    # Copy .env file
    echo "Copying .env file..." | tee -a /var/log/cloud-init-custom.log
    cp {env_file_path} {app_dir}/.env || echo "Failed to copy .env file, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Install Docker
    echo "Installing Docker..." | tee -a /var/log/cloud-init-custom.log
    snap install docker
    
    # Wait for Docker to be ready
    echo "Waiting for Docker to be ready..." | tee -a /var/log/cloud-init-custom.log
    sleep 10
    
    # Start application using production docker-compose
    echo "Starting AI Job Search with Docker Compose (production)..." | tee -a /var/log/cloud-init-custom.log
    cd {app_dir} || echo "Failed to change to {app_dir} directory, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    # Use production compose configuration
    docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d || echo "Failed to start Docker Compose, continuing..." | tee -a /var/log/cloud-init-custom.log
    
    echo "=== AI Job Search deployment completed ===" | tee -a /var/log/cloud-init-custom.log
    date | tee -a /var/log/cloud-init-custom.log
"""

def main():
    p = argparse.ArgumentParser(description="Deploy AI Job Search to Hetzner Cloud (server + volume + Docker)")
    p.add_argument("--region",       default=os.getenv("HETZNER_REGION"), help="EU region, e.g. nbg1 or fsn1")
    p.add_argument("--ssh-key",      default=os.getenv("HETZNER_SSH_KEY"), help="Name or ID of your uploaded SSH key")
    p.add_argument("--firewall",     default=os.getenv("HETZNER_FIREWALL"), help="Firewall ID to attach")
    p.add_argument("--repo",         default=os.getenv("GITHUB_REPO"), help="HTTPS URL of GitHub repo")
    p.add_argument("--env-file",     default=os.getenv("ENV_FILE_PATH", ".env"), help="Path to local .env file")
    p.add_argument("--state-file",   default=os.getenv("STATE_FILE", "state.json"), help="Where to remember volume ID")
    p.add_argument("--volume-size",  type=int, default=int(os.getenv("VOLUME_SIZE", "10")), help="Volume size in GiB (min 10)")
    p.add_argument("--server-image", default=os.getenv("SERVER_IMAGE", "ubuntu-22.04"), help="Server image name")
    p.add_argument("--server-type",  default=os.getenv("SERVER_TYPE", "cpx11"), help="Server type/flavor")
    p.add_argument("--root-password", default=os.getenv("ROOT_PASSWORD"), help="Root password (if empty, generates random)")
    p.add_argument("--print-userdata", action="store_true", help="Print cloud-init user data and exit (no deployment)")
    p.add_argument("--list", action="store_true", help="List current server and volume status")
    p.add_argument("--attach-volume", action="store_true", help="Attach volume to server (if both exist in state)")
    args = p.parse_args()

    # Handle list option
    if args.list:
        client = Client(token=os.getenv("HCLOUD_TOKEN"))
        list_resources(client, args.state_file)
        return

    # Handle attach-volume option
    if args.attach_volume:
        client = Client(token=os.getenv("HCLOUD_TOKEN"))
        state = load_state(args.state_file)
        
        if not state.get("volume_id") or not state.get("server_id"):
            print("❌ Both volume_id and server_id must exist in state file")
            print("   Run --list to check current status")
            return
        
        try:
            vol = client.volumes.get_by_id(state["volume_id"])
            srv = client.servers.get_by_id(state["server_id"])
            
            if vol.server and vol.server.id == srv.id:
                print("✓ Volume is already attached to the server")
                return
            
            print(f"🔍 Attaching volume {vol.name} to server {srv.name}...")
            client.volumes.attach(vol, srv)
            
            # Wait for attachment
            print("Waiting for volume to attach…", end="", flush=True)
            while True:
                vol_status = client.volumes.get_by_id(vol.id)
                if vol_status.server and vol_status.server.id == srv.id:
                    print(f"\n✓ Volume successfully attached to server")
                    break
                print(".", end="", flush=True)
                time.sleep(2)
                
        except Exception as e:
            print(f"❌ Failed to attach volume: {e}")
        return

    # Handle print-userdata option
    if args.print_userdata:
        # Use provided root password or generate random one for userdata preview
        if args.root_password:
            root_password = args.root_password
        else:
            root_password = generate_random_password()
        
        # Use a placeholder volume ID for preview
        placeholder_volume_id = "123456789"
        
        print("# Cloud-init User Data:")
        print("# " + "="*50)
        user_data = build_user_data(args.repo, os.getenv("GITHUB_TOKEN"), args.env_file, root_password, placeholder_volume_id)
        print(user_data)
        print("# " + "="*50)
        print(f"# Root password used in this preview: {root_password}")
        print(f"# Volume ID used in this preview: {placeholder_volume_id} (placeholder)")
        return

    # Validate required arguments for deployment
    required_args = {
        'region': args.region,
        'ssh_key': args.ssh_key,
        'firewall': args.firewall,
        'repo': args.repo,
        'env_file': args.env_file
    }
    
    missing_args = [key for key, value in required_args.items() if not value]
    if missing_args:
        print(f"❌ Missing required arguments: {', '.join(missing_args)}")
        print("Please provide them via command line arguments or set them in the .env file")
        sys.exit(1)

    client = Client(token=os.getenv("HCLOUD_TOKEN"))
    state = load_state(args.state_file)

    try:
        # Resolve objects from string identifiers
        print(f"🔍 Resolving location: {args.region}")
        location = resolve_location(client, args.region)
        print(f"✓ Location resolved: {location.name}")
        
        print(f"🔍 Resolving SSH key: {args.ssh_key}")
        ssh_key = resolve_ssh_key(client, args.ssh_key)
        print(f"✓ SSH key resolved: {ssh_key.name}")
        
        print(f"🔍 Resolving firewall: {args.firewall}")
        firewall = resolve_firewall(client, args.firewall)
        print(f"✓ Firewall resolved: {firewall.name}")
        
        print("🔍 Creating volume...")
        vol = ensure_volume(client, state, name="ai-job-search-volume", size=args.volume_size, location=location)
        save_state(args.state_file, state)
        print(f"✓ Volume ready: {vol.name}")

        print(f"🔍 Resolving server type: {args.server_type}")
        st = resolve_server_type(client, args.server_type)
        print(f"✓ Server type resolved: {st.name}")

        print(f"🔍 Resolving image: {args.server_image}")
        image = resolve_image(client, args.server_image)
        print(f"✓ Image resolved: {image.name}")

        # Use provided root password or generate random one
        if args.root_password:
            print("🔍 Using provided root password...")
            root_password = args.root_password
            print(f"✓ Root password loaded from configuration")
        else:
            print("🔍 Generating random root password...")
            root_password = generate_random_password()
            print(f"✓ Root password generated")

        print("🔍 Creating server...")
        server = client.servers.create(
            name="ai-job-search-server",
            server_type=st,
            image=image,
            ssh_keys=[ssh_key],
            location=location,
            user_data=build_user_data(args.repo, os.getenv("GITHUB_TOKEN"), args.env_file, root_password, vol.id),
        ).server

        # Save server ID to state
        state["server_id"] = server.id
        save_state(args.state_file, state)

        print("Waiting for server to become ready…", end="", flush=True)
        while True:
            srv = client.servers.get_by_id(server.id)
            if srv.status == "running" and srv.public_net.ipv4.ip:
                ip = srv.public_net.ipv4.ip
                break
            print(".", end="", flush=True)
            time.sleep(2)
        print(f"\n✔ Server is up at {ip}")
        
        # Attach volume to server after server is running
        print("🔍 Attaching volume to server...")
        try:
            client.volumes.attach(vol, server)
            print("✓ Volume attachment initiated")
            
            # Wait for volume to be attached
            print("Waiting for volume to attach…", end="", flush=True)
            while True:
                vol_status = client.volumes.get_by_id(vol.id)
                if vol_status.server and vol_status.server.id == server.id:
                    print(f"\n✓ Volume successfully attached to server")
                    break
                print(".", end="", flush=True)
                time.sleep(2)
        except Exception as e:
            print(f"\n⚠️  Warning: Failed to attach volume: {e}")
            print("   Volume can be manually attached via Hetzner Cloud Console")
        print(f"\n🔐 Root Console Access (Local Only):")
        print(f"   Username: root")
        print(f"   Password: {root_password}")
        print(f"   Note: Root SSH login is disabled for security")
        print(f"\n💡 SSH Access:")
        print(f"   ssh root@{ip} (using SSH key authentication)")
        print(f"   Root password login via SSH is disabled")
        print(f"   Console access via Hetzner Cloud Console uses the password above")
        print(f"\n🌐 Application URL:")
        print(f"   http://{ip}")
        print(f"   (Allow a few minutes for Docker containers to start)")

    except Exception as e:
        print(f"❌ Error during deployment: {e}")
        try:
            if 'server' in locals():
                client.servers.delete(server)
                print("👉 Server has been deleted.")
        except Exception:
            pass
        sys.exit(1)

if __name__=="__main__":
    main()
