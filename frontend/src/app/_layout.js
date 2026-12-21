import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack, router, useSegments, useRootNavigationState } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFonts } from 'expo-font';
import { Ubuntu_400Regular, Ubuntu_500Medium, Ubuntu_700Bold } from '@expo-google-fonts/ubuntu';
import { getToken, getMe, getCachedProfile, removeToken } from '../api/auth';
import { subscribeChanges } from '../utils/events';
import ToastProvider from '../components/ToastProvider';
import OfflineProvider from '../components/OfflineProvider';
import { colors } from '../theme/theme';
import { useReducedMotion } from '../components/ui';
export default function RootLayout() {
  const reduced = useReducedMotion();
  const [session, setSession] = useState(null);
  const [ready, setReady] = useState(false);
  const segments = useSegments();
  const navigation = useRootNavigationState();
  const [fontsLoaded] = useFonts({ Ubuntu_400Regular, Ubuntu_500Medium, Ubuntu_700Bold });
  const [iconsLoaded, iconsError] = useFonts(Ionicons.font);
  useEffect(() => {
    let alive = true;
    const restore = async () => {
      try {
        const token = await getToken();
        let profile = null;
        if (token) {
          try { profile = await getMe(); }
          catch (e) {
            if (e.response?.status === 401) await removeToken();
            else profile = await getCachedProfile();
          }
        }
        if (alive) setSession(profile);
      } finally { if (alive) setReady(true); }
    };
    restore();
    const unsubscribe = subscribeChanges((type) => { if (type === 'session') restore(); });
    return () => { alive = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (session?.id) import('../services/notifications').then((notifications) => notifications.restoreNotifications(session.id)).catch(() => {});
  }, [session?.id]);
  useEffect(() => {
    if (!ready || !navigation?.key) return;
    const publicPage = ['login', 'register'].includes(segments[0]);
    if (!session && !publicPage) router.replace('/login');
    if (session && publicPage) router.replace('/(tabs)');
  }, [ready, session, segments, navigation?.key]);
  return <SafeAreaProvider><ToastProvider>
    {!fontsLoaded || (!iconsLoaded && !iconsError) || !ready ? <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}><ActivityIndicator color={colors.lavenderDark} accessibilityLabel="Загрузка приложения" /></View>
      : <OfflineProvider><Stack key={session?.id || 'guest'} screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'slide_from_right', animationDuration: reduced ? 0 : 300 }}>
        <Stack.Protected guard={!session}><Stack.Screen name="login" /><Stack.Screen name="register" /></Stack.Protected>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="(tabs)" /><Stack.Screen name="record" options={{ animation: reduced ? 'none' : 'fade' }} />
          <Stack.Screen name="edit-expense" /><Stack.Screen name="confirm" />
        </Stack.Protected>
      </Stack></OfflineProvider>}
  </ToastProvider></SafeAreaProvider>;
}
