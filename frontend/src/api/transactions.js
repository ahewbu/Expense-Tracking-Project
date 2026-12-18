import { api, timezone } from './client';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
export { errorMessage } from './client';
export const createTransaction = async (text, context = {}) => (
  await api.post('/api/v1/transactions/parse-and-save', { text, timezone: timezone(), ...context })
).data;
export const getTransactionPage = async (params = {}, signal) => (
  await api.get('/api/v1/transactions/', { params: { timezone: timezone(), ...params },
    paramsSerializer: { indexes: null }, signal })
).data;
export const getTransactions = async () => (await getTransactionPage()).items;
export const getCategories = async () => (await api.get('/api/v1/transactions/categories')).data;
export const createCategory = async (data) => (await api.post('/api/v1/transactions/categories', data)).data;
export const updateCategory = async (id, data) => (await api.patch('/api/v1/transactions/categories/' + id, data)).data;
export const deleteCategory = async (id) => api.delete('/api/v1/transactions/categories/' + id);
export const updateTransaction = async (id, data) => (await api.patch('/api/v1/transactions/' + id, data)).data;
export const deleteTransaction = async (id) => api.delete('/api/v1/transactions/' + id);
export const getTransaction = async (id) => (await api.get('/api/v1/transactions/item/' + id)).data;
export const sendVoiceTransaction = async (uri, context = {}) => {
  const body = new FormData();
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    body.append('file', new globalThis.File([blob], 'voice.m4a', { type: blob.type || 'audio/m4a' }));
  } else body.append('file', { uri, name: 'voice.m4a', type: 'audio/m4a' });
  Object.entries({ timezone: timezone(), ...context }).forEach(([key, value]) => body.append(key, value));
  return (await api.post('/api/v1/transactions/voice', body, { timeout: 90000 })).data;
};
export const login = async (email, password) => {
  const form = 'username=' + encodeURIComponent(email) + '&password=' + encodeURIComponent(password);
  return (await api.post('/api/v1/auth/login', form, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).data;
};
export const register = async (email, password, full_name) => (await api.post('/api/v1/auth/register', { email, password, full_name })).data;
export const updateProfile = async (data) => (await api.patch('/api/v1/auth/me', data, { keepSessionOn401: true })).data;
export const logout = async () => api.post('/api/v1/auth/logout');
export const getInsightsSnapshot = async (date_from, date_to) => (await api.get('/api/v1/insights/snapshot', { params: { date_from, date_to, timezone: timezone() } })).data;
export const getInsights = async (date_from, date_to, refresh = false) => (await api.get('/api/v1/insights/', { params: { date_from, date_to, timezone: timezone(), refresh }, timeout: 60000 })).data;
export const getStatsSummary = async (date_from, date_to, preset) => (await api.get('/api/v1/stats/summary', { params: { date_from, date_to, preset, timezone: timezone() } })).data;
export const normalizeTransactionResult = (raw) => ({ transaction: raw?.transaction || raw,
  categoryMatch: raw?.category_match || 'unknown', suggestedNewCategory: raw?.suggested_new_category || null });
export const isFallbackTransaction = (transaction) => !!transaction?.description?.startsWith('[Сбой');
export const exportTransactions = async (params = {}) => {
  const response = await api.get('/api/v1/transactions/export', { params: { timezone: timezone(), ...params },
    paramsSerializer: { indexes: null }, responseType: 'text' });
  // Text response decoding can remove the server's UTF-8 BOM.
  // Ensure exactly one BOM in both browser downloads and native exports.
  const csvText = '\uFEFF' + response.data.replace(/^\uFEFF+/, '');
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([csvText], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'expenses.csv'; anchor.click(); URL.revokeObjectURL(url);
  } else {
    const file = new File(Paths.cache, 'expenses.csv');
    file.create({ overwrite: true }); file.write(csvText);
    try { await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Сохранить расходы' }); }
    finally { file.delete(); }
  }
};
