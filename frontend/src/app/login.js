import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useState } from 'react';
import { router } from 'expo-router';
import { login } from '../api/transactions';
import { saveToken } from '../api/auth';
import { showToast } from '../utils/toast';
import { colors, radii, text as t } from '../theme/theme';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    if (!email.trim() || !password) {
      showToast('warning', 'Введите email и пароль');
      return;
    }

    setLoading(true);
    try {
      const data = await login(email.trim(), password);
      await saveToken(data.access_token);
      router.replace('/(tabs)');
    } catch (e) {
      const status = e.response?.status;
      const detail = e.response?.data?.detail;

      if (status === 429) {
        // Обработка rate limit (уже есть в интерцепторе, но дублируем для ясности)
        const retryAfter = e.response?.headers?.['retry-after'];
        const seconds = retryAfter ? ` через ${retryAfter} сек` : '';
        showToast('warning', `Слишком много попыток${seconds}. Подождите минуту.`);
      } else if (status === 422) {
        // Обработка валидации от бэка
        if (Array.isArray(detail)) {
          const msgs = detail.map(d => d.msg).filter(Boolean);
          showToast('error', msgs.join('; ') || 'Проверьте заполнение полей');
        } else if (typeof detail === 'string') {
          showToast('error', detail);
        } else {
          showToast('error', 'Проверьте заполнение полей');
        }
      } else if (status === 401) {
        showToast('error', 'Неверный email или пароль');
      } else {
        showToast('error', 'Не удалось войти. Попробуйте позже.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Вход</Text>
        <Text style={styles.subtitle}>Войдите в аккаунт для учёта расходов</Text>

        <View style={styles.form}>
          {/* Email */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="example@mail.ru"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
          </View>

          {/* Пароль */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Пароль</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Введите пароль"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoComplete="password"
            />
            <Text style={styles.passwordHint}>
              Минимум 8 символов, заглавная, строчная, цифра, спецсимвол
            </Text>
          </View>

          {/* Кнопка входа */}
          <TouchableOpacity
            style={[styles.button, (!email.trim() || !password) && styles.buttonDisabled]}
            onPress={handleLogin}
            disabled={!email.trim() || !password || loading}
          >
            <Text style={styles.buttonText}>{loading ? 'Вход...' : 'Войти'}</Text>
          </TouchableOpacity>

          {/* Ссылка на регистрацию */}
          <TouchableOpacity onPress={() => router.replace('/register')}>
            <Text style={styles.link}>Нет аккаунта? Зарегистрироваться</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { flexGrow: 1, justifyContent: 'center', padding: 24 },
  title: { ...t.h1, textAlign: 'center', marginBottom: 8 },
  subtitle: { ...t.body, color: colors.textMuted, textAlign: 'center', marginBottom: 32 },
  form: { gap: 16 },
  inputGroup: { gap: 6 },
  label: { ...t.label, color: colors.textSecondary },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.button,
    padding: 16,
    fontSize: 16,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
  },
  passwordHint: { ...t.caption, color: colors.textMuted, marginTop: 4 },
  button: {
    backgroundColor: colors.lavender,
    borderRadius: radii.button,
    padding: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  buttonDisabled: { backgroundColor: colors.border, opacity: 0.5 },
  buttonText: { fontFamily: 'Ubuntu_500Medium', fontSize: 16, color: '#FFFFFF' },
  link: { ...t.body, color: colors.lavender, textAlign: 'center', marginTop: 16 },
});