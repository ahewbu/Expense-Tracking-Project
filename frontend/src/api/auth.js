import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import axios from 'axios';
import { API_BASE_URL } from './config';
import { emitChange } from '../utils/events';

let webToken = null;
let webProfile = null;
const TOKEN_KEY = 'jwt_token';
export const getToken = async () => {
  if (Platform.OS === 'web') return webToken;
  let token = await SecureStore.getItemAsync(TOKEN_KEY);
  if (!token) {
    token = await AsyncStorage.getItem(TOKEN_KEY);
    if (token) {
      await SecureStore.setItemAsync(TOKEN_KEY, token);
      await AsyncStorage.removeItem(TOKEN_KEY);
    }
  }
  return token;
};
export const getCachedProfile = async () => {
  if (Platform.OS === 'web') return webProfile;
  const raw = await SecureStore.getItemAsync('session_profile');
  return raw ? JSON.parse(raw) : null;
};
export const removeToken = async () => {
  const profile = await getCachedProfile().catch(() => null);
  if (profile) {
    try { const notifications = await import('../services/notifications'); await notifications.disableNotifications(profile.id, true); } catch { /* Выход не зависит от доступности ОС уведомлений. */ }
  }
  webToken = null; webProfile = null;
  if (Platform.OS !== 'web') {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await SecureStore.deleteItemAsync('session_profile');
  }
  await AsyncStorage.removeItem(TOKEN_KEY);
  emitChange('session');
};
export const getMe = async () => {
  const token = await getToken();
  const response = await axios.get(API_BASE_URL + '/api/v1/auth/me', {
    timeout: 15000, headers: { Authorization: 'Bearer ' + token },
  });
  const user = response.data;
  if (Platform.OS === 'web') webProfile = user;
  else await SecureStore.setItemAsync('session_profile', JSON.stringify(user));
  return user;
};
export const saveToken = async (token) => {
  if (Platform.OS === 'web') webToken = token;
  else await SecureStore.setItemAsync(TOKEN_KEY, token);
  try { await getMe(); } catch (error) { await removeToken(); throw error; }
  emitChange('session');
};
