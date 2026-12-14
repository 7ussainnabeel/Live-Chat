# OmniChat AI — Self-Hosted Omnichannel Live Chat Platform

A complete, self-hosted, cross-platform AI-powered customer communication ecosystem (Web, Windows/macOS/Linux Desktop, iOS/Android Mobile) with a single centralized NestJS backend, PostgreSQL + `pgvector` database, Redis/BullMQ workers, and Socket.IO real-time synchronization.

## Quick Start (Docker Compose)

```bash
cp .env.example .env
./scripts/install.sh
```

## Workspaces

- `packages/shared` — Shared TypeScript enums, Socket.IO event contracts, Zod schemas, and normalization helpers.
- `apps/backend` — Centralized NestJS REST API, Socket.IO `/ws` gateway, BullMQ workers, channel connectors, AI orchestrator, RAG, CRM, and Prisma schema.
- `apps/web` — React + TypeScript + Vite + Tailwind CSS unified inbox & administration dashboard.
- `apps/widget` — Embeddable Shadow-DOM JavaScript live-chat widget (`widget.js`).
- `apps/desktop` — Electron desktop app for Windows, macOS, and Linux.
- `apps/mobile` — Native Expo React Native app for iOS and Android (QR pairing, biometrics, offline queue, push notifications).

## Documentation

- [Installation & Operations Guide](docs/INSTALLATION.md)
- [REST & WebSocket API Reference](docs/API.md)
- [Administrator & Channel Integration Guide](docs/ADMIN_GUIDE.md)
- [Testing Guide](docs/TESTING.md)
