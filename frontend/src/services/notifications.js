import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });
const settingsKey = (owner) => 'notifications-' + owner;
export const getNotificationSettings = async (owner) => JSON.parse(await AsyncStorage.getItem(settingsKey(owner)) || '{"enabled":false,"ids":[]}');
export async function disableNotifications(owner, preservePreference = false) {
  const settings = await getNotificationSettings(owner);
  await Promise.all(settings.ids.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
  await AsyncStorage.setItem(settingsKey(owner), JSON.stringify({ enabled: preservePreference && settings.enabled, ids: [] }));
}
export async function enableNotifications(owner) {
  if (Platform.OS === 'web') throw new Error('Локальные уведомления доступны в мобильном приложении');
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('reminders', { name: 'Напоминания', importance: Notifications.AndroidImportance.DEFAULT });
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Разрешение на уведомления не получено');
  await disableNotifications(owner);
  const ids = [];
  try {
    ids.push(await Notifications.scheduleNotificationAsync({ content: { title: 'Expense Tracker', body: 'Запишите сегодняшние расходы' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 21, minute: 0, channelId: 'reminders' } }));
    ids.push(await Notifications.scheduleNotificationAsync({ content: { title: 'Expense Tracker', body: 'Посмотрите, как изменились расходы за неделю' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: 1, hour: 18, minute: 0, channelId: 'reminders' } }));
    await AsyncStorage.setItem(settingsKey(owner), JSON.stringify({ enabled: true, ids }));
  } catch (error) {
    await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id)));
    throw error;
  }
}
export async function testNotification() {
  await Notifications.scheduleNotificationAsync({ content: { title: 'Expense Tracker', body: 'Уведомления включены' }, trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 } });
}

export async function restoreNotifications(owner) {
  if (Platform.OS === 'web') return;
  const settings = await getNotificationSettings(owner);
  if (settings.enabled && !settings.ids.length) {
    try { await enableNotifications(owner); } catch { await disableNotifications(owner); }
  }
}
