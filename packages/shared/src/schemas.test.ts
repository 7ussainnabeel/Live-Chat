import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, sendMessageSchema, MessageType } from './index';

test('normalizePhone strips formatting characters', () => {
  assert.equal(normalizePhone('+1 (555) 123-4567'), '+15551234567');
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone(null), null);
});

test('sendMessageSchema applies defaults', () => {
  const parsed = sendMessageSchema.parse({ content: 'Hello world' });
  assert.equal(parsed.content, 'Hello world');
  assert.equal(parsed.messageType, MessageType.TEXT);
});
