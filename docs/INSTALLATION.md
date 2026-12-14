# Installation, Upgrade, Backup & Recovery

## Requirements
- Ubuntu Server / Proxmox Linux VM / Cloud VPS with Docker Engine 24+ and Docker Compose v2.
- 2 vCPU, 4 GB RAM minimum (8 GB recommended for local Ollama or heavy RAG indexing).

## One-Command Installation
```bash
./scripts/install.sh
```
This script copies `.env.example` to `.env`, generates cryptographically random `JWT_SECRET` and `ENCRYPTION_KEY`, builds all containers (`postgres` with `pgvector`, `redis`, `backend`, `worker`, `web`), runs database migrations, and verifies `/api/health`.

## Cloudflare Tunnel (Optional)
Set `CLOUDFLARE_TUNNEL_TOKEN` in `.env` and run:
```bash
docker compose --profile tunnel up -d
```

## Upgrade
```bash
./scripts/upgrade.sh
```
Persistent volumes (`pgdata`, `redisdata`, `uploads`) are preserved across upgrades.

## Backup & Restore
```bash
./scripts/backup.sh
./scripts/restore.sh backups/db_YYYYMMDD_HHMMSS.sql.gz
```

## Health Check & Uninstall
```bash
./scripts/healthcheck.sh
# Uninstall (WARNING: --volumes deletes database data)
docker compose down --volumes --remove-orphans
```
