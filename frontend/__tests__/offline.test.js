jest.mock('expo-secure-store', () => {
  const values = new Map();
  return { getItemAsync: jest.fn(async (key) => values.get(key) || null), setItemAsync: jest.fn(async (key, value) => values.set(key, value)) };
});
jest.mock('expo-file-system', () => {
  const files = new Map();
  class File {
    constructor(...parts) { this.uri = parts.map((p) => p.uri || p).join('/'); this.name = this.uri.split('/').pop(); }
    get exists() { return files.has(this.uri); }
    create() { files.set(this.uri, new Uint8Array()); }
    write(data) { files.set(this.uri, new Uint8Array(data)); }
    async bytes() { if (!this.exists) throw new Error('missing'); return files.get(this.uri); }
    delete() { files.delete(this.uri); }
    move(target) { if (target.exists) throw new Error('exists'); files.set(target.uri, files.get(this.uri)); files.delete(this.uri); this.uri = target.uri; }
  }
  class Directory { constructor(...parts) { this.uri = parts.join('/'); } create() {} }
  return { File, Directory, Paths: { document: 'document', cache: 'cache' }, __files: files };
});
jest.mock('expo-crypto', () => {
  const crypto = require('node:crypto');
  class Key {
    constructor(bytes) { this.value = Buffer.from(bytes); }
    static async generate() { return new Key(crypto.randomBytes(32)); }
    static async import(value, encoding) { return new Key(typeof value === 'string' ? Buffer.from(value, encoding) : value); }
    async encoded() { return this.value.toString('base64'); }
  }
  return {
    randomUUID: () => crypto.randomUUID(), AESEncryptionKey: Key,
    AESSealedData: { fromCombined: (bytes) => Buffer.from(bytes) },
    aesEncryptAsync: async (bytes, key) => {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key.value, iv);
      const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
      return { combined: async () => Buffer.concat([iv, body, cipher.getAuthTag()]) };
    },
    aesDecryptAsync: async (sealed, key) => {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key.value, sealed.subarray(0, 12));
      decipher.setAuthTag(sealed.subarray(-16));
      return Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]);
    },
  };
});
jest.mock('@react-native-community/netinfo', () => ({ fetch: jest.fn(async () => ({ isConnected: false })) }));
jest.mock('../src/api/auth', () => ({ getCachedProfile: jest.fn() }));
jest.mock('../src/api/client', () => ({ timezone: () => 'Europe/Samara' }));
jest.mock('../src/api/transactions', () => ({ createTransaction: jest.fn(), sendVoiceTransaction: jest.fn() }));
jest.mock('../src/utils/events', () => ({ emitChange: jest.fn() }));
import { __files, File } from 'expo-file-system';
import { getCachedProfile } from '../src/api/auth';
import { createTransaction } from '../src/api/transactions';
import { enqueueText, enqueueVoice, getQueue, syncQueue, operationContext } from '../src/services/offline';
let sequence = 0;
let owner;
beforeEach(() => {
  owner = 'test-owner-' + (++sequence); __files.clear(); jest.clearAllMocks(); getCachedProfile.mockResolvedValue({ id: owner });
});
test('text queue is encrypted and survives reading from storage', async () => {
  const context = operationContext(owner);
  await enqueueText('Конфиденциальная фраза 500', context);
  expect([...__files.values()].some((bytes) => Buffer.from(bytes).toString().includes('Конфиденциальная'))).toBe(false);
  const rows = await getQueue(owner);
  expect(rows[0].text).toBe('Конфиденциальная фраза 500');
  expect(rows[0].captured_at).toBe(context.captured_at);
});
test('voice queue encrypts audio and removes plaintext only after saving', async () => {
  const source = new File('input.m4a'); source.create(); source.write(Buffer.from('private audio sample'));
  await enqueueVoice(source.uri, operationContext(owner));
  expect(source.exists).toBe(false);
  expect((await getQueue(owner))[0].kind).toBe('voice');
  expect([...__files.values()].some((bytes) => Buffer.from(bytes).toString().includes('private audio sample'))).toBe(false);
});
test('queue is isolated between accounts and cannot sync under another account', async () => {
  await enqueueText('Покупка 100', operationContext(owner));
  expect(await getQueue('another-owner')).toEqual([]);
  getCachedProfile.mockResolvedValue({ id: 'another-owner' });
  await syncQueue(owner);
  expect(createTransaction).not.toHaveBeenCalled();
  expect(await getQueue(owner)).toHaveLength(1);
});
test('retry preserves operation identity and removes successful item once', async () => {
  const context = operationContext(owner);
  await enqueueText('Покупка 100', context);
  createTransaction.mockRejectedValueOnce({ response: { status: 503 } }).mockResolvedValue({});
  await syncQueue(owner);
  expect((await getQueue(owner))[0].attempts).toBe(1);
  await syncQueue(owner);
  expect(await getQueue(owner)).toEqual([]);
  expect(createTransaction).toHaveBeenNthCalledWith(1, 'Покупка 100', context);
  expect(createTransaction).toHaveBeenNthCalledWith(2, 'Покупка 100', context);
});
test('partially written journal never replaces a valid previous queue', async () => {
  await enqueueText('Покупка 100', operationContext(owner));
  __files.set('document/expense-offline/' + owner + '.next', Buffer.from('broken'));
  expect(await getQueue(owner)).toHaveLength(1);
});

test('a permanently rejected expense does not block the next expense', async () => {
  await enqueueText('Rejected expense', operationContext(owner));
  await enqueueText('Valid expense', operationContext(owner));
  createTransaction.mockRejectedValueOnce({ response: { status: 422 } }).mockResolvedValue({});

  const result = await syncQueue(owner);

  expect(createTransaction).toHaveBeenCalledTimes(2);
  expect(result.completed).toBe(1);
  expect(result.remaining).toBe(1);
  expect(result.retryable).toBe(false);
  expect((await getQueue(owner))[0].state).toBe('failed');
  await syncQueue(owner);
  expect(createTransaction).toHaveBeenCalledTimes(2);
});

test('exhausted retries do not prevent a later expense from synchronizing', async () => {
  await enqueueText('Retry limit', operationContext(owner));
  createTransaction.mockRejectedValue({ response: { status: 503 } });
  for (let attempt = 0; attempt < 5; attempt++) await syncQueue(owner);
  await enqueueText('New expense', operationContext(owner));
  createTransaction.mockResolvedValue({});

  const result = await syncQueue(owner);

  expect(createTransaction).toHaveBeenCalledTimes(6);
  expect(result.completed).toBe(1);
  expect(result.retryable).toBe(false);
  expect((await getQueue(owner))[0].attempts).toBe(5);
});

test('an occupied speech service does not block a queued text expense', async () => {
  const source = new File('busy.m4a'); source.create(); source.write(Buffer.from('audio'));
  await enqueueVoice(source.uri, operationContext(owner));
  await enqueueText('Text expense', operationContext(owner));
  const { sendVoiceTransaction } = require('../src/api/transactions');
  sendVoiceTransaction.mockRejectedValue({ response: { status: 503 } });
  createTransaction.mockResolvedValue({});

  const result = await syncQueue(owner);

  expect(createTransaction).toHaveBeenCalledTimes(1);
  expect(result.completed).toBe(1);
  expect(result.retryable).toBe(true);
  expect((await getQueue(owner))[0].kind).toBe('voice');
  expect([...__files.keys()].some((path) => path.startsWith('cache/'))).toBe(false);
});

test('an expired session pauses the queue until login without consuming retries', async () => {
  await enqueueText('First expense', operationContext(owner));
  await enqueueText('Second expense', operationContext(owner));
  createTransaction.mockRejectedValue({ response: { status: 401 } });

  const result = await syncQueue(owner);

  expect(createTransaction).toHaveBeenCalledTimes(1);
  expect(result.retryable).toBe(false);
  expect((await getQueue(owner)).map((row) => row.attempts)).toEqual([0, 0]);
});

test('corrupt local audio remains recoverable and does not block a text expense', async () => {
  const source = new File('corrupt.m4a'); source.create(); source.write(Buffer.from('audio'));
  await enqueueVoice(source.uri, operationContext(owner));
  await enqueueText('Valid expense', operationContext(owner));
  const audio = (await getQueue(owner))[0].audio;
  __files.set('document/expense-offline/' + audio, Buffer.from('corrupt ciphertext'));
  createTransaction.mockResolvedValue({});

  const result = await syncQueue(owner);

  expect(createTransaction).toHaveBeenCalledTimes(1);
  expect(result.completed).toBe(1);
  expect(result.retryable).toBe(false);
  expect((await getQueue(owner))[0].state).toBe('failed');
  expect(__files.has('document/expense-offline/' + audio)).toBe(true);
  expect([...__files.keys()].some((path) => path.startsWith('cache/'))).toBe(false);
});
