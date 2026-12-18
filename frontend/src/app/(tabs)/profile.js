import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Switch, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { getMe, getCachedProfile, removeToken } from '../../api/auth';
import { updateProfile, logout, errorMessage } from '../../api/transactions';
import { getNotificationSettings, enableNotifications, disableNotifications, testNotification } from '../../services/notifications';
import { passwordChecks } from '../../components/AuthForm';
import { useOffline } from '../../components/OfflineProvider';
import { Page, Header, Field, Button, Sheet, Confirm, ErrorText, s } from '../../components/ui';
import { colors, text as t } from '../../theme/theme';
import { showToast } from '../../utils/toast';
export default function ProfileScreen() {
  const [user, setUser] = useState(null), [modal, setModal] = useState(''), [name, setName] = useState(''), [oldPassword, setOldPassword] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [enabled, setEnabled] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const offline = useOffline();
  const generation = useRef(0);
  const load = async () => {
    const currentRequest = ++generation.current;
    try {
      const current = await getMe();
      const settings = await getNotificationSettings(current.id);
      if (currentRequest === generation.current) { setUser(current); setEnabled(settings.enabled); }
    } catch (e) {
      const cached = await getCachedProfile();
      if (currentRequest === generation.current) { setUser(cached); setError(errorMessage(e)); }
    }
  };
  useFocusEffect(useCallback(() => { load(); return () => { generation.current++; }; }, []));
  const open = (value) => { setError(''); setName(user?.full_name || ''); setPassword(''); setConfirmation(''); setOldPassword(''); setModal(value); };
  const save = async () => {
    if (modal === 'name' && !name.trim()) { setError('Введите имя'); return; }
    if (modal === 'password' && (!oldPassword || !passwordChecks(password).every(Boolean) || password !== confirmation)) { setError('Проверьте текущий пароль, сложность нового и совпадение паролей'); return; }
    setBusy(true); setError('');
    try {
      await updateProfile(modal === 'name' ? { full_name: name.trim() } : { old_password: oldPassword, new_password: password });
      if (modal === 'password') {
        await removeToken(); showToast('success', 'Пароль изменён. Войдите заново'); router.replace('/login');
      } else { await load(); showToast('success', 'Имя обновлено'); }
      setModal('');
    } catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const toggle = async (value) => {
    if (!user || busy) return;
    setBusy(true);
    try { if (value) await enableNotifications(user.id); else await disableNotifications(user.id); setEnabled(value); }
    catch (e) { showToast('error', e.message); }
    finally { setBusy(false); }
  };
  const signOut = async () => {
    setBusy(true);
    try { await logout(); } catch { /* Локальный выход доступен и без сети. */ }
    try { await removeToken(); setModal(''); router.replace('/login'); }
    catch (e) { setError(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const row = (title, icon, action, danger = false) => <Pressable key={title} onPress={action} accessibilityRole="button" style={[s.card, s.row, { minHeight: 60 }]}>
    <Ionicons name={icon} size={22} color={danger ? colors.terracottaDark : colors.lavenderDark} /><Text style={[t.body, { flex: 1, color: danger ? colors.terracottaDark : colors.text }]}>{title}</Text><Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
  </Pressable>;
  if (!user) return <Page><Header title="Аккаунт" /><ActivityIndicator color={colors.lavenderDark} accessibilityLabel="Загрузка профиля" /><ErrorText message={error} />{error && <Button title="Повторить" onPress={load} />}</Page>;
  return <Page scroll><Header title="Аккаунт" />
    <View style={{ alignItems: 'center', marginBottom: 28 }}>
      <View style={{ width: 80, height: 80, borderRadius: 40, borderWidth: 2, borderColor: colors.lavender, backgroundColor: colors.lavenderSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[t.h1, { color: colors.lavenderDark }]}>{user?.full_name?.split(' ').slice(0, 2).map((part) => part[0]).join('')}</Text>
      </View><Text style={[t.h2, { marginTop: 16 }]}>{user?.full_name}</Text><Text style={t.body}>{user?.email}</Text>
    </View>
    {row('Изменить имя', 'person-outline', () => open('name'))}
    {row('Сменить пароль', 'lock-closed-outline', () => open('password'))}
    <View style={[s.card, s.row]}><Ionicons name="notifications-outline" size={22} color={colors.lavenderDark} /><Text style={[t.body, { flex: 1 }]}>Уведомления</Text>
      <Switch accessibilityLabel="Уведомления" value={enabled} disabled={busy} onValueChange={toggle} trackColor={{ true: colors.lavenderDark }} /></View>
    {enabled && <Button title="Проверить уведомление" secondary onPress={() => testNotification().then(() => showToast('info', 'Уведомление придёт через 5 секунд')).catch((e) => showToast('error', e.message))} style={{ marginBottom: 12 }} />}
    {row('О приложении', 'information-circle-outline', () => open('about'))}
    {row('Выйти из аккаунта', 'log-out-outline', () => open('logout'), true)}
    <ErrorText message={error} />
    <Sheet visible={['name', 'password'].includes(modal)} title={modal === 'name' ? 'Изменить имя' : 'Сменить пароль'} onClose={() => !busy && setModal('')} centered>
      {modal === 'name' ? <Field label="Имя" value={name} onChangeText={setName} maxLength={150} /> : <>
        <Field label="Текущий пароль" value={oldPassword} onChangeText={setOldPassword} secureTextEntry />
        <Field label="Новый пароль" value={password} onChangeText={setPassword} secureTextEntry />
        <Text style={[t.caption, { marginBottom: 12 }]}>От 8 символов, заглавная и строчная латинские буквы, цифра и спецсимвол. До 72 байт UTF-8.</Text>
        <Field label="Подтвердите новый пароль" value={confirmation} onChangeText={setConfirmation} secureTextEntry />
      </>}<ErrorText message={error} /><Button title="Сохранить" onPress={save} loading={busy} />
    </Sheet>
    <Sheet visible={modal === 'about'} title="О приложении" onClose={() => setModal('')} centered>
      <Text style={t.h2}>Expense Tracker</Text><Text style={[t.body, { marginVertical: 16 }]}>Версия {Constants.expoConfig?.version || Constants.nativeAppVersion}</Text>
      <Text style={t.body}>Учёт расходов голосом и текстом, категории и аналитика с ИИ.</Text><Text style={[t.body, { marginTop: 16 }]}>Команда «Геленджик 2007»</Text>
    </Sheet>
    <Confirm visible={modal === 'logout'} title="Выйти из аккаунта?" onCancel={() => !busy && setModal('')} onConfirm={signOut} loading={busy} confirmTitle="Выйти"
      message={offline.rows.length ? 'Есть несинхронизированные расходы. Они останутся в зашифрованной очереди этой учётной записи и будут доступны после повторного входа.' : 'Локальная сессия будет завершена.'} />
  </Page>;
}
