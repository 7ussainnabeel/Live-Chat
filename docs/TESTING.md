# Testing Documentation

## Automated Tests

Run all shared and backend unit tests:
```bash
npm run test:shared
npm run test:backend
```

Build verification across all workspaces:
```bash
npm run build:shared
npm run build:backend
npm run build:web
npm run build:widget
npm run build:desktop
```

## Covered Automated Test Suites
- `packages/shared/src/schemas.test.ts`: Phone normalization and Zod message schema validation.
- `apps/backend/src/common/crypto.service.spec.ts`: AES-256-GCM credential encryption/decryption.
- `apps/backend/src/messaging/messaging.service.spec.ts`: Webhook deduplication, human-ownership AI blocking, and offline `clientTempId` idempotency.
- `apps/backend/src/ai/ai-orchestrator.service.spec.ts`: Prompt injection detection and English/Arabic handover triggers.
- `apps/backend/src/devices/devices.service.spec.ts`: Ephemeral QR pairing generation and single-use token enforcement.
- `apps/backend/src/crm/crm.service.spec.ts`: Verified email/phone duplicate detection without unsafe name-only merging.
