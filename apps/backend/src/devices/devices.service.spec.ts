import { BadRequestException } from '@nestjs/common';
import { DevicesService } from './devices.service';
import { DeviceType } from '@livechat/shared';

describe('DevicesService', () => {
  const mockPrisma = {
    pairingToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    device: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    deviceSession: {
      updateMany: jest.fn(),
    },
    $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
  };

  const service = new DevicesService(
    mockPrisma as never,
    { sha256: (s: string) => `hash_${s}` } as never,
    { log: jest.fn() } as never,
    { issueSessionTokens: jest.fn() } as never,
    { emitToUser: jest.fn() } as never,
  );

  it('generates a short-lived QR pairing session without permanent access tokens', async () => {
    mockPrisma.pairingToken.create.mockResolvedValue({ id: 'pair-1' });
    const res = await service.createPairingSession('user-1');

    expect(res.pairingId).toBe('pair-1');
    expect(res.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(res.token).toHaveLength(64);
  });

  it('rejects expired or already-confirmed pairing tokens', async () => {
    mockPrisma.pairingToken.findUnique.mockResolvedValue({
      id: 'pair-1',
      status: 'CONFIRMED',
      expiresAt: new Date(Date.now() + 60000),
    });

    await expect(
      service.confirmPairing({
        rawToken: 'abc',
        password: 'pass',
        deviceName: 'iPhone',
        deviceType: DeviceType.MOBILE_IOS,
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
