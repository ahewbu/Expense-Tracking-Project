import axios from 'axios';
import { API_BASE_URL } from './config';
import { getToken, removeToken } from './auth';
import { showToast } from '../utils/toast';
import { emitChange } from '../utils/events';
export const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const api = axios.create({ baseURL: API_BASE_URL, timeout: 30000 });
api.interceptors.request.use(async (config) => {
  const token = await getToken();
  if (token) config.headers.Authorization = 'Bearer ' + token;
  return config;
});
export const errorMessage = (error) => {
  const detail = error.response?.data?.detail;
  if (Array.isArray(detail)) return detail.map((entry) => entry.msg).join('. ');
  if (typeof detail === 'string') return detail;
  if (!error.response) return /timeout/i.test(error.message || '') ? 'Сервер долго отвечает. Попробуйте ещё раз' : 'Нет подключения к интернету';
  return 'Не удалось выполнить действие. Попробуйте ещё раз';
};
api.interceptors.response.use((response) => {
  if (response.config.method !== 'get') emitChange();
  return response;
}, async (error) => {
  if (error.response?.status === 401 && !/\/auth\/(login|register)/.test(error.config?.url || '')) {
    if (!error.config?.keepSessionOn401) {
      await removeToken();
      showToast('info', 'Сессия истекла. Войдите заново');
    }
  }
  return Promise.reject(error);
});
