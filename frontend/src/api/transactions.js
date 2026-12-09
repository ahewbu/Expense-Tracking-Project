import axios from 'axios';
import { API_BASE_URL } from './config';
import { getToken } from './auth';
import { showToast } from '../utils/toast';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
});

api.interceptors.request.use(async (config) => {
  const token = await getToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    const method = (error.config?.method || 'get').toLowerCase();
    const isAuth = url.includes('/auth/');
    const isLoginRequest = url.includes('/auth/login') || url.includes('/auth/register');
    const isGetRead = method === 'get' && !isAuth; // фоновое чтение данных

    // 401 — всегда критично (кроме самого логина/регистрации)
    if (status === 401 && !isLoginRequest) {
      showToast('info', 'Сессия истекла. Войдите заново.');
    }
    // 429 — всегда показываем (и для GET, и для мутаций)
    if (status === 429) {
      const retryAfter = error.response?.headers?.['retry-after'];
      const seconds = retryAfter ? ` через ${retryAfter} сек` : '';
      showToast('warning', `Слишком много попыток${seconds}. Подождите минуту.`);
    }

    // Для фоновых GET-чтений дальше молчим — экран сам покажет fallback
    if (isGetRead) {
      return Promise.reject(error);
    }

    // === Ниже — только для мутаций и auth-запросов ===
    if (status === 413) showToast('error', 'Файл слишком большой (макс. 10 МБ).');
    if (status === 502) showToast('warning', 'Сервер не успел обработать запрос. Попробуйте ещё раз.');
    if (status === 422) {
      const detail = error.response?.data?.detail;
      const msg = Array.isArray(detail)
        ? detail[0]?.msg || 'Проверьте заполнение полей'
        : detail || 'Проверьте заполнение полей';
      showToast('warning', msg);
    }
    if (!error.response) {
      const isTimeout =
        error.code === 'ECONNABORTED' ||
        /timeout/i.test(error.message || '') ||
        error.message?.includes('90000');
      if (isTimeout) {
        showToast('error', 'Сервер слишком долго не отвечает. Попробуйте ещё раз.');
      } else {
        showToast('error', 'Нет подключения к интернету. Проверьте сеть.');
      }
    }
    return Promise.reject(error);
  }
);

// === Транзакции ===
export const createTransaction = async (text) => {
  const response = await api.post('/api/v1/transactions/parse-and-save', { text });
  return response.data;
};

export const getTransactions = async () => {
  const response = await api.get('/api/v1/transactions/');
  // Бэк возвращает {items, total, skip, limit}
  return response.data.items || response.data;
};

// ИСПРАВЛЕНО: без trailing slash — роут бэка /categories, редирект 307 ломался за прокси
export const getCategories = async () => {
  const response = await api.get('/api/v1/transactions/categories');
  return response.data;
};

export const updateTransaction = async (id, data) => {
  const response = await api.patch(`/api/v1/transactions/${id}`, data);
  return response.data;
};

// ИСПРАВЛЕНО: без trailing slash
export const createCategory = async (data) => {
  const response = await api.post('/api/v1/transactions/categories', {
    name: data.name,
    icon: data.icon || '',
    color: data.color || null,
  });
  return response.data;
};

export const updateCategory = async (id, data) => {
  const response = await api.patch(`/api/v1/transactions/categories/${id}`, data);
  return response.data;
};

export const deleteCategory = async (id) => {
  const response = await api.delete(`/api/v1/transactions/categories/${id}`);
  return response.data;
};

export const deleteTransaction = async (transactionId) => {
  const response = await api.delete(`/api/v1/transactions/${transactionId}`);
  return response.data;
};

// === Голосовой ввод ===
export const sendVoiceTransaction = async (uri) => {
  let payload;
  if (uri.startsWith('http') || uri.startsWith('blob:')) {
    const resp = await fetch(uri);
    const blob = await resp.blob();
    payload = new FormData();
    payload.append('file', new File([blob], 'voice.m4a', { type: 'audio/m4a' }));
  } else {
    payload = new FormData();
    payload.append('file', { uri, name: 'voice.m4a', type: 'audio/m4a' });
  }

  const doRequest = () =>
    api.post('/api/v1/transactions/voice', payload, { timeout: 90000 });

  try {
    const response = await doRequest();
    return response.data;
  } catch (e) {
    const retriable = e.response?.status === 502 || !e.response;
    if (retriable) {
      console.warn('🔁 Повтор голосового запроса после', e.response?.status || 'network error');
      await new Promise((r) => setTimeout(r, 5000));
      const response = await doRequest();
      return response.data;
    }
    throw e;
  }
};

// === Авторизация ===
export const login = async (email, password) => {
  const formData = new URLSearchParams();
  formData.append('username', email);
  formData.append('password', password);
  const response = await api.post('/api/v1/auth/login', formData.toString(), {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  });
  return response.data;
};

export const register = async (email, password, fullName) => {
  const response = await api.post('/api/v1/auth/register', {
    email,
    password,
    full_name: fullName,
  });
  return response.data;
};

// === Инсайты и аналитика ===
export const getInsights = async (dateFrom, dateTo) => {
  const response = await api.get('/api/v1/insights/', {
    params: { date_from: dateFrom, date_to: dateTo },
    timeout: 60000,
  });
  return response.data;
};

export const getStatsSummary = async (dateFrom, dateTo) => {
  const response = await api.get('/api/v1/stats/summary', {
    params: { date_from: dateFrom, date_to: dateTo },
    timeout: 30000,
  });
  return response.data;
};

// === Хелперы контрактов ===
export const normalizeTransactionResult = (raw) => {
  if (!raw) return { transaction: null, categoryMatch: 'exact', suggestedNewCategory: null };
  if (raw.transaction) {
    return {
      transaction: raw.transaction,
      categoryMatch: raw.category_match || 'exact',
      suggestedNewCategory: raw.suggested_new_category || null,
    };
  }
  return {
    transaction: raw,
    categoryMatch: raw.category_match || 'exact',
    suggestedNewCategory: raw.suggested_new_category || null,
  };
};

export const isFallbackTransaction = (transaction) => {
  return !!transaction?.description?.startsWith('[Сбой');
};