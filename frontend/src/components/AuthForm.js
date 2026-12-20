import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Page, Button, Field, ErrorText } from './ui';
import { login, register, errorMessage } from '../api/transactions';
import { saveToken } from '../api/auth';
import { showToast } from '../utils/toast';
import { colors, gradients, text as t } from '../theme/theme';

// ─── ЛИМИТ ПОПЫТОК ВХОДА ───────────────────────────────────────────
// Максимум подряд неудачных попыток входа до блокировки.
const MAX_LOGIN_ATTEMPTS = 5;
// Длительность блокировки, секунд.
const BLOCK_SECONDS = 60;
// Текст тоста, текста под формой и причины блокировки.
const RATE_MESSAGE = 'Слишком много попыток, вы заблокированы на минуту, попробуйте позже.';
// ───────────────────────────────────────────────────────────────────

export const passwordChecks = (password) => [password.length >= 8 && new TextEncoder().encode(password).length <= 72,
  /[A-Z]/.test(password) && /[a-z]/.test(password), /\d/.test(password), /[^A-Za-z0-9]/.test(password)];

// Достаём читаемое сообщение сервера даже при нестандартной форме ответа.
const extractMessage = (e) => {
  const detail = e?.response?.data?.detail;
  if (typeof detail === 'string' && detail.trim()) return detail;
  if (detail && typeof detail.message === 'string' && detail.message.trim()) return detail.message;
  return errorMessage(e);
};

export default function AuthForm({ registration = false }) {
  const [email, setEmail] = useState(''), [name, setName] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [attempts, setAttempts] = useState(0);
  const checks = passwordChecks(password), strength = checks.filter(Boolean).length;
  useEffect(() => { if (!retry) return; const timer = setTimeout(() => setRetry(retry - 1), 1000); return () => clearTimeout(timer); }, [retry]);
  const submit = async () => {
    if (busy || retry) return;
    if (!/^[^\s@]+@[^\s@]+.[^\s@]+$/.test(email.trim()) || !password) { setError('Проверьте email и пароль'); return; }
    if (registration && (!name.trim() || !checks.every(Boolean) || password !== confirmation)) {
      setError(password !== confirmation ? 'Пароли не совпадают' : 'Проверьте имя и требования к паролю'); return;
    }
    setBusy(true); setError('');
    try {
      if (registration) { await register(email.trim(), password, name.trim()); showToast('success', 'Регистрация успешна'); router.replace('/login'); }
      else {
        const result = await login(email.trim(), password);
        setAttempts(0);
        await saveToken(result.access_token);
        router.replace('/(tabs)');
      }
    } catch (e) {
      let message = extractMessage(e);
      const status = e?.response?.status;
      if (registration && status === 400) message = 'На эту почту уже зарегистрирован аккаунт';
      if (!registration) {
        // Считаем ЛЮБУЮ неудачу входа: 401/403, серверный 429,
        // и даже случаи, когда обёртка login потеряла статус ответа.
        const next = attempts + 1;
        if (status === 429 || next >= MAX_LOGIN_ATTEMPTS || !message) {
          message = RATE_MESSAGE;
          setAttempts(0);
          setRetry(Number(e?.response?.headers?.['retry-after']) || BLOCK_SECONDS);
        } else {
          setAttempts(next);
        }
      }
      setError(message || RATE_MESSAGE);
      showToast('error', message || RATE_MESSAGE);
    } finally { setBusy(false); }
  };
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
    <Page scroll style={{ paddingTop: 40 }}>
      <LinearGradient colors={gradients.accent} style={{ width: 80, height: 80, borderRadius: 40, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', marginBottom: 24 }}>
        <Ionicons name="wallet" size={36} color={colors.white} />
      </LinearGradient>
      <Text style={[t.h1, { textAlign: 'center' }]}>{registration ? 'Регистрация' : 'Вход в аккаунт'}</Text>
      {registration && <Text style={[t.body, { color: colors.textSecondary, textAlign: 'center', marginTop: 8 }]}>Создайте аккаунт</Text>}
      <View style={{ marginTop: 28 }}>
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" maxLength={255} editable={!busy} />
        {registration && <Field label="ФИО" value={name} onChangeText={setName} maxLength={150} autoComplete="name" editable={!busy} />}
        <Field label="Пароль" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" maxLength={100} editable={!busy} />
        {registration && <>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>{checks.map((_, i) => <View key={i} style={{ flex: 1, height: 6, borderRadius: 3,
            backgroundColor: i >= strength ? colors.border : strength < 2 ? colors.terracotta : strength < 4 ? colors.sand : colors.oliveDeep }} />)}</View>
          <Text style={[t.caption, { marginBottom: 16 }]}>Минимум 8 символов, заглавная и строчная латинские буквы, цифра и спецсимвол. Максимум 72 байта UTF-8.</Text>
          <Field label="Подтвердите пароль" value={confirmation} onChangeText={setConfirmation} secureTextEntry maxLength={100} editable={!busy} />
        </>}
        <ErrorText message={error} />
        <Button title={retry ? 'Попробуйте через ' + retry + ' с' : registration ? 'Зарегистрироваться' : 'Войти'} loading={busy} disabled={retry > 0} onPress={submit} />
        <Pressable onPress={() => router.replace(registration ? '/login' : '/register')} accessibilityRole="link" style={{ minHeight: 52, justifyContent: 'center' }}>
          <Text style={[t.body, { color: colors.lavenderDark, textAlign: 'center' }]}>{registration ? 'Уже есть аккаунт? Войти' : 'Нет аккаунта? Зарегистрироваться'}</Text>
        </Pressable>
      </View>
    </Page>
  </KeyboardAvoidingView>;
}