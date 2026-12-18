import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { File, Directory, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { getCachedProfile } from '../api/auth';
import { createTransaction, sendVoiceTransaction } from '../api/transactions';
import { timezone } from '../api/client';
import { emitChange } from '../utils/events';

let chain = Promise.resolve();
const exclusive = (work) => { const result = chain.then(work, work); chain = result.catch(() => {}); return result; };
const directory = () => {
  const dir = new Directory(Paths.document, 'expense-offline');
  dir.create({ idempotent: true, intermediates: true });
  return dir;
};
const fileFor = (name) => new File(directory(), name);
const keys = new Map();
async function keyFor(owner) {
  if (Platform.OS === 'web') throw new Error('Защищённое офлайн-хранилище доступно в мобильном приложении');
  if (keys.has(owner)) return keys.get(owner);
  let encoded = await SecureStore.getItemAsync('offline-key-' + owner);
  let key;
  if (encoded) key = await Crypto.AESEncryptionKey.import(encoded, 'base64');
  else {
    key = await Crypto.AESEncryptionKey.generate();
    encoded = await key.encoded('base64');
    await SecureStore.setItemAsync('offline-key-' + owner, encoded);
  }
  keys.set(owner, key);
  return key;
}
async function encrypt(owner, bytes) {
  return (await Crypto.aesEncryptAsync(bytes, await keyFor(owner))).combined();
}
async function decrypt(owner, bytes) {
  return Crypto.aesDecryptAsync(Crypto.AESSealedData.fromCombined(bytes), await keyFor(owner));
}
async function load(owner) {
  if (!owner || Platform.OS === 'web') return [];
  let found = false;
  for (const suffix of ['.next', '.queue']) {
    const file = fileFor(owner + suffix);
    if (!file.exists) continue;
    found = true;
    try {
      const bytes = await decrypt(owner, await file.bytes());
      const rows = JSON.parse(new TextDecoder().decode(bytes));
      if (!Array.isArray(rows) || rows.some((row) => row.owner_id !== owner || !row.client_operation_id)) continue;
      return rows;
    } catch { /* Сохраняем повреждённый файл и пробуем предыдущую завершённую запись. */ }
  }
  if (found) throw new Error('Очередь повреждена. Исходные файлы сохранены для восстановления');
  return [];
}

async function save(owner, rows) {
  const bytes = await encrypt(owner, new TextEncoder().encode(JSON.stringify(rows)));
  const temp = fileFor(owner + '.next');
  temp.create({ overwrite: true }); temp.write(bytes);
  const target = fileFor(owner + '.queue');
  if (target.exists) target.delete();
  temp.move(target);
  emitChange('queue');
}
export const getQueue = (owner) => exclusive(() => load(owner));
export const operationContext = (owner) => ({ owner_id: owner, client_operation_id: Crypto.randomUUID(),
  captured_at: new Date().toISOString(), timezone: timezone() });
export async function enqueueText(text, context) {
  return exclusive(async () => {
    const rows = await load(context.owner_id);
    rows.push({ ...context, text, kind: 'text', state: 'pending', attempts: 0 });
    await save(context.owner_id, rows);
  });
}
export async function enqueueVoice(uri, context) {
  return exclusive(async () => {
    const source = new File(uri);
    const encrypted = fileFor(context.client_operation_id + '.audio');
    encrypted.create({ overwrite: true });
    encrypted.write(await encrypt(context.owner_id, await source.bytes()));
    const rows = await load(context.owner_id);
    rows.push({ ...context, audio: encrypted.name, kind: 'voice', state: 'pending', attempts: 0 });
    await save(context.owner_id, rows);
    source.delete();
  });
}
export const canQueue = (error) => !error.response || error.response.status >= 500;
export async function submitText(text, context) {
  const state = await NetInfo.fetch();
  if (state.isConnected === false) { await enqueueText(text, context); return { local: true }; }
  try { return await createTransaction(text, context); }
  catch (error) { if (!canQueue(error)) throw error; await enqueueText(text, context); return { local: true }; }
}
export async function submitVoice(uri, context) {
  const state = await NetInfo.fetch();
  if (state.isConnected === false) { await enqueueVoice(uri, context); return { local: true }; }
  try { const result = await sendVoiceTransaction(uri, context); if (Platform.OS !== 'web') { const original = new File(uri); if (original.exists) original.delete(); } return result; }
  catch (error) { if (!canQueue(error)) throw error; await enqueueVoice(uri, context); return { local: true }; }
}
export async function syncQueue(owner) {
  return exclusive(async () => {
    let rows = await load(owner);
    let completed = 0;
    let sessionPaused = false;
    for (const row of [...rows]) {
      if ((await getCachedProfile())?.id !== owner) { sessionPaused = true; break; }
      if (row.attempts >= 5 || row.state === 'failed') continue;
      let temp;
      let requestStarted = false;
      try {
        const { owner_id, client_operation_id, captured_at, timezone: zone } = row;
        const context = { owner_id, client_operation_id, captured_at, timezone: zone };
        if (row.kind === 'voice') {
          const encrypted = fileFor(row.audio);
          temp = new File(Paths.cache, 'expense-sync-' + client_operation_id + '.m4a');
          temp.create({ overwrite: true });
          temp.write(await decrypt(owner, await encrypted.bytes()));
          requestStarted = true;
          await sendVoiceTransaction(temp.uri, context);
        } else {
          requestStarted = true;
          await createTransaction(row.text, context);
        }
        rows = rows.filter((entry) => entry.client_operation_id !== row.client_operation_id);
        await save(owner, rows);
        if (row.audio && fileFor(row.audio).exists) fileFor(row.audio).delete();
        completed++;
      } catch (error) {
        if (error.response?.status === 401) { sessionPaused = true; break; }
        row.attempts++;
        row.state = requestStarted && canQueue(error) ? 'pending' : 'failed';
        row.error = error.response?.status === 409 ? 'Конфликт операции. Проверьте историю перед повтором' : 'Не удалось синхронизировать';
        rows = rows.map((entry) => entry.client_operation_id === row.client_operation_id ? row : entry);
        await save(owner, rows);
        // При потере связи ждём следующего подключения. Ошибка отдельной
        // операции не мешает отправить остальные текстовые и голосовые расходы.
        if (requestStarted && !error.response) break;
      } finally { if (temp?.exists) temp.delete(); }
    }
    emitChange();
    const retryable = !sessionPaused && rows.some((row) => row.state !== 'failed' && row.attempts < 5);
    return { completed, remaining: rows.length, retryable };
  });
}
export const retryQueue = (owner) => exclusive(async () => {
  const rows = (await load(owner)).map((row) => ({ ...row, state: 'pending', attempts: 0 }));
  await save(owner, rows);
});
