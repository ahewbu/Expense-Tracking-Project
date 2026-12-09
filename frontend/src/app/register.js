import { View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useState } from 'react';
import { router } from 'expo-router';
import { register } from '../api/transactions';
import { showToast } from '../utils/toast';
import { colors, radii, text as t } from '../theme/theme';

// Regex для валидации
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UPPERCASE_REGEX = /[A-ZА-ЯЁ]/;
const LOWERCASE_REGEX = /[a-zа-яё]/;
const DIGIT_REGEX = /[0-9]/;
const SPECIAL_REGEX = /[!@#$%^&*(),.?":{}|<>_\-+=\[\]\\\/`~;'"']/;

export default function RegisterScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);

  // Валидация пароля
  const hasUppercase = UPPERCASE_REGEX.test(password);
  const hasLowercase = LOWERCASE_REGEX.test(password);
  const hasDigit = DIGIT_REGEX.test(password);
  const hasSpecial = SPECIAL_REGEX.test(password);
  const hasMinLength = password.length >= 8;
  const hasMaxLength = password.length <= 128;

  const passwordScore = [hasUppercase, hasLowercase, hasDigit, hasSpecial, hasMinLength].filter(Boolean).length;

  // Валидация формы
  const isEmailValid = EMAIL_REGEX.test(email);
  const isPasswordValid = hasUppercase && hasLowercase && hasDigit && hasSpecial && hasMinLength && hasMaxLength;
  const isFormValid = isEmailValid && isPasswordValid && fullName.trim().length > 0;

  const handleRegister = async () => {
    if (!isFormValid) {
      showToast('warning', 'Проверьте заполнение полей');
      return;
    }

    setLoading(true);
    try {
      await register(email, password, fullName.trim());
      showToast('success', 'Регистрация успешна! Теперь войдите в аккаунт.'); // F-4
      router.replace('/login');
    } catch (e) {
      const status = e.response?.status;
      const detail = e.response?.data?.detail;

      if (status === 400 && detail?.includes('уже существует')) {
        showToast('error', 'Пользователь с таким email уже существует');
      } else if (status === 422) {
        // Обработка валидации бэка
        if (Array.isArray(detail)) {
          const msgs = detail.map(d => d.msg).filter(Boolean);
          showToast('error', msgs.join('; ') || 'Проверьте заполнение полей');
        } else if (typeof detail === 'string') {
          showToast('error', detail);
        } else {
          showToast('error', 'Проверьте заполнение полей');
        }
      } else {
        showToast('error', 'Не удалось зарегистрироваться. Попробуйте позже.');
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
        <Text style={styles.title}>Регистрация</Text>
        <Text style={styles.subtitle}>Создайте аккаунт для учёта расходов</Text>

        <View style={styles.form}>
          {/* Email */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={[styles.input, !isEmailValid && email.length > 0 && styles.inputError]}
              value={email}
              onChangeText={setEmail}
              placeholder="example@mail.ru"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            {!isEmailValid && email.length > 0 && (
              <Text style={styles.errorText}>Некорректный email</Text>
            )}
          </View>

          {/* Полное имя */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Полное имя</Text>
            <TextInput
              style={styles.input}
              value={fullName}
              onChangeText={setFullName}
              placeholder="Иван Иванов"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="words"
              autoComplete="name"
            />
          </View>

          {/* Пароль */}
          <View style={styles.inputGroup}>
            <Text style={styles.label}>Пароль</Text>
            <TextInput
              style={[styles.input, !isPasswordValid && password.length > 0 && styles.inputError]}
              value={password}
              onChangeText={setPassword}
              placeholder="Минимум 8 символов"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoComplete="password-new"
            />

            {/* Индикатор сложности */}
            {password.length > 0 && (
              <View style={styles.passwordRequirements}>
                <View style={styles.requirementRow}>
                  <Text style={[styles.requirementText, hasMinLength && styles.requirementMet]}>
                    {hasMinLength ? '✓' : '○'} Минимум 8 символов
                  </Text>
                  <Text style={[styles.requirementText, hasUppercase && styles.requirementMet]}>
                    {hasUppercase ? '✓' : '○'} Заглавная буква
                  </Text>
                </View>
                <View style={styles.requirementRow}>
                  <Text style={[styles.requirementText, hasLowercase && styles.requirementMet]}>
                    {hasLowercase ? '✓' : '○'} Строчная буква
                  </Text>
                  <Text style={[styles.requirementText, hasDigit && styles.requirementMet]}>
                    {hasDigit ? '✓' : '○'} Цифра
                  </Text>
                </View>
                <View style={styles.requirementRow}>
                  <Text style={[styles.requirementText, hasSpecial && styles.requirementMet]}>
                    {hasSpecial ? '✓' : '○'} Спецсимвол (!@#$%^&*)
                  </Text>
                </View>

                {/* Полоска прогресса */}
                <View style={styles.progressBar}>
                  <View style={[styles.progressFill, { width: `${(passwordScore / 5) * 100}%` }]} />
                </View>
              </View>
            )}
          </View>

          {/* Кнопка регистрации */}
          <TouchableOpacity
            style={[styles.button, !isFormValid && styles.buttonDisabled]}
            onPress={handleRegister}
            disabled={!isFormValid || loading}
          >
            <Text style={styles.buttonText}>{loading ? 'Регистрация...' : 'Зарегистрироваться'}</Text>
          </TouchableOpacity>

          {/* Ссылка на вход */}
          <TouchableOpacity onPress={() => router.replace('/login')}>
            <Text style={styles.link}>Уже есть аккаунт? Войти</Text>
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
  inputError: { borderColor: colors.terracotta },
  errorText: { ...t.caption, color: colors.terracotta, marginTop: 4 },
  passwordRequirements: {
    backgroundColor: colors.surface,
    borderRadius: radii.card,
    padding: 12,
    marginTop: 8,
    gap: 8,
  },
  requirementRow: { flexDirection: 'row', gap: 16, flexWrap: 'wrap' },
  requirementText: { ...t.caption, color: colors.textMuted, flex: 1 },
  requirementMet: { color: colors.success },
  progressBar: {
    height: 4,
    backgroundColor: colors.border,
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.lavender,
    borderRadius: 2,
    transition: 'width 0.3s ease',
  },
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