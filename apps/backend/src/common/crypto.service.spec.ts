import { ConfigService } from '@nestjs/config';
import { CryptoService } from './crypto.service';

describe('CryptoService', () => {
  const service = new CryptoService({
    get: () => 'unit-test-32-byte-secret-key-123456',
  } as unknown as ConfigService);

  it('encrypts and decrypts secrets using AES-256-GCM', () => {
    const secret = 'sk-live-super-secret-api-key-123';
    const encrypted = service.encrypt(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(':')).toHaveLength(3);
    expect(service.decrypt(encrypted)).toBe(secret);
  });

  it('encrypts and decrypts JSON credentials', () => {
    const creds = { apiKey: 'waha-key', serverUrl: 'http://waha:3000' };
    const enc = service.encryptJson(creds);
    expect(service.decryptJson(enc)).toEqual(creds);
  });
});
