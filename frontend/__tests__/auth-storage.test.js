import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getToken, removeToken } from '../src/api/auth';
import { emitChange } from '../src/utils/events';
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), removeItem: jest.fn() }));
jest.mock('../src/services/notifications', () => { throw new Error('OS notification adapter unavailable'); });
jest.mock('axios', () => ({}));
jest.mock('../src/api/config', () => ({ API_BASE_URL: 'http://localhost:8000' }));
jest.mock('../src/utils/events', () => ({ emitChange: jest.fn() }));
beforeEach(() => {
  jest.clearAllMocks();
  SecureStore.getItemAsync.mockReset().mockResolvedValue(null);
  SecureStore.setItemAsync.mockReset().mockResolvedValue();
  SecureStore.deleteItemAsync.mockReset().mockResolvedValue();
  AsyncStorage.getItem.mockReset().mockResolvedValue(null);
  AsyncStorage.removeItem.mockReset().mockResolvedValue();
});
test('legacy token migrates to SecureStore before plaintext removal', async () => {
  AsyncStorage.getItem.mockResolvedValue('legacy-test-token');
  expect(await getToken()).toBe('legacy-test-token');
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith('jwt_token', 'legacy-test-token');
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith('jwt_token');
  expect(SecureStore.setItemAsync.mock.invocationCallOrder[0]).toBeLessThan(AsyncStorage.removeItem.mock.invocationCallOrder[0]);
});
test('failed secure migration retains the recoverable legacy token', async () => {
  AsyncStorage.getItem.mockResolvedValue('legacy-test-token');
  SecureStore.setItemAsync.mockRejectedValue(new Error('Keystore unavailable'));
  await expect(getToken()).rejects.toThrow('Keystore unavailable');
  expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
});
test('unavailable notification adapter does not prevent local logout', async () => {
  SecureStore.getItemAsync.mockResolvedValue(JSON.stringify({ id: 'owner-test' }));
  await removeToken();
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('jwt_token');
  expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith('session_profile');
  expect(emitChange).toHaveBeenCalledWith('session');
});
