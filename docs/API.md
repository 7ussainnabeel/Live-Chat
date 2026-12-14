# REST & WebSocket API Documentation

Base URL: `/api` (protected routes require `Authorization: Bearer <accessToken>`).

## Authentication & Sessions
- `POST /api/auth/register` — Create organization, system roles, and initial Super Admin user.
- `POST /api/auth/login` — Authenticate user and issue device-bound JWT + refresh token.
- `POST /api/auth/refresh` — Rotate refresh token and issue new access token.
- `POST /api/auth/logout` — Revoke current device session.
- `GET /api/auth/me` — Fetch authenticated user profile and organization settings.

## Unified Inbox & Messaging
- `GET /api/inbox/conversations` — Filter by `category` (`all`, `mine`, `unassigned`, `assigned`, `ai`, `human`, `pending`, `resolved`, `archived`, `spam`, `priority`, `unread`, `attention`), `channel`, `agentId`, `departmentId`, `search`, `dateFrom`, `dateTo`.
- `GET /api/inbox/conversations/:id` — Full conversation history, customer profile, tags, and internal notes.
- `PATCH /api/inbox/conversations/:id` — Assign agent/department, update status/priority/tags, or change AI/Human ownership.
- `POST /api/inbox/conversations/:id/messages` — Send reply (idempotent via `clientTempId`).
- `POST /api/inbox/conversations/:id/notes` — Add internal agent note.
- `POST /api/inbox/messages/:messageId/retry` — Retry failed outbound message.

## Channel Integrations & Webhooks
- `GET /api/channels/connections` / `POST /api/channels/connections`
- `POST /api/channels/connections/:id/test`
- `GET /api/channels/waha/:id/qr` / `POST /api/channels/waha/:id/start`
- `POST /api/webhooks/waha/:connectionId`
- `GET|POST /api/webhooks/meta/:connectionId` (WhatsApp Cloud, Instagram, Facebook Messenger)
- `POST /api/webhooks/tiktok/:connectionId`
- `GET /api/widget/:siteKey/config` / `POST /api/widget/:siteKey/messages`

## AI, Knowledge Base & Handover
- `GET|POST /api/ai/providers` / `GET|POST /api/ai/models` / `GET|POST|PATCH /api/ai/agents`
- `GET|POST /api/ai/knowledge-bases` / `POST /api/ai/knowledge-bases/:kbId/documents/upload|url|text`
- `GET /api/ai/knowledge-bases/search?q=...`
- `POST /api/ai/conversations/:id/escalate`

## QR Device Pairing & Devices
- `POST /api/devices/pairing/create` — Generate single-use 5-minute pairing QR code.
- `POST /api/devices/pairing/inspect` — Preview account details from scanned QR token.
- `POST /api/devices/pairing/confirm` — Confirm pairing with password and issue device tokens.
- `GET /api/devices` / `PATCH /api/devices/:id` / `DELETE /api/devices/:id`
