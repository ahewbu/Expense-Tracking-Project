import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, Pressable, StyleSheet, View, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, text as t } from '../theme/theme';

export const money = (value) => {
  const formatted = Number(value || 0).toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const cleaned = formatted.replace(/[\s\u00A0\u202F\u2009\u2008\u2007\u2006\u2005\u2004\u2003\u2002\u2001\u2000\uFEFF]/g, '\u00A0');
  return cleaned + '\u00A0₽';
};

export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => { AccessibilityInfo.isReduceMotionEnabled().then(setReduced); const event = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced); return () => event.remove(); }, []);
  return reduced;
}

// style — влияет на обёртку (ширина, внешние отступы),
// buttonStyle — влияет на сам прямоугольник кнопки (высота, внутренние отступы, радиус).
export function Button({ title, onPress, loading, disabled, secondary, danger, style, buttonStyle }) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduced = useReducedMotion();
  const animate = (value) => Animated.timing(scale, { toValue: value, duration: reduced ? 0 : 100, useNativeDriver: Platform.OS !== 'web' }).start();
  return <Animated.View style={[{ transform: [{ scale }] }, style]}><Pressable accessibilityRole="button" accessibilityLabel={title}
    disabled={disabled || loading} onPress={onPress} onPressIn={() => animate(.95)} onPressOut={() => animate(1)}
    style={[s.button, secondary && s.secondary, danger && { backgroundColor: colors.terracottaDark }, (disabled || loading) && { opacity: .5 }, buttonStyle]}>
    {loading ? <ActivityIndicator color={secondary ? colors.lavenderDark : colors.white} /> : <Text style={{ ...t.body, fontFamily: 'Ubuntu_500Medium', color: secondary ? colors.lavenderDark : colors.white }}>{title}</Text>}
  </Pressable></Animated.View>;
}

export function IconButton({ name, label, onPress, color = colors.lavenderDark }) {
  return <Pressable onPress={onPress} accessibilityLabel={label} accessibilityRole="button" style={s.iconButton}><Ionicons name={name} size={24} color={color} /></Pressable>;
}

export function Header({ title, onBack, action }) {
  return <View style={s.header}>{onBack && <IconButton name="arrow-back" label="Назад" onPress={onBack} />}<Text style={[t.h2, { flex: 1 }]}>{title}</Text>{action}</View>;
}

export function Page({ children, scroll = false, style }) {
  const Wrapper = scroll ? ScrollView : View;
  return <SafeAreaView style={s.page} edges={['top', 'left', 'right']}><Wrapper style={{ flex: 1 }} contentContainerStyle={scroll ? { paddingBottom: 24 } : undefined}>
    <View style={[s.content, style]}>{children}</View></Wrapper></SafeAreaView>;
}

export function Field({ label, style, secureTextEntry, ...props }) {
  const [visible, setVisible] = useState(false);
  return <View style={[{ marginBottom: 12 }, style]}>{label ? <Text style={[t.label, { marginBottom: 8 }]}>{label}</Text> : null}
    <View style={s.fieldRow}><TextInput placeholderTextColor={colors.textMuted} style={[s.input, secureTextEntry && { paddingRight: 48 }]}
      secureTextEntry={secureTextEntry && !visible} accessibilityLabel={label || props.placeholder} {...props} />
      {secureTextEntry && <View style={s.eye}><IconButton name={visible ? 'eye-off-outline' : 'eye-outline'} label={visible ? 'Скрыть пароль' : 'Показать пароль'} onPress={() => setVisible(!visible)} /></View>}
    </View></View>;
}

export function ErrorText({ message }) { return message ? <Text accessibilityRole="alert" style={[t.body, { color: colors.terracottaDark, marginVertical: 8 }]}>{message}</Text> : null; }

export function Sheet({ visible, onClose, title, children, centered = false, dismissible = true }) {
  const progress = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    progress.setValue(0);
    const animation = Animated.timing(progress, { toValue: visible ? 1 : 0, duration: reduced ? 0 : 400, useNativeDriver: Platform.OS !== 'web' });
    animation.start(); return () => animation.stop();
  }, [visible, reduced]);
  return <Modal visible={visible} transparent animationType="none" onRequestClose={dismissible ? onClose : () => {}}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={[s.overlay, centered && { justifyContent: 'center', padding: 16 }]}>
      <Animated.View style={[s.sheet, centered && { borderRadius: radii.card, maxWidth: 500, alignSelf: 'center', width: '100%' }, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [centered ? 16 : 350, 0] }) }] }]}>
        <Header title={title} action={dismissible ? <IconButton name="close" label="Закрыть" onPress={onClose} /> : null} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>{children}</ScrollView>
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function Confirm({ visible, title, message, onCancel, onConfirm, loading, confirmTitle = 'Подтвердить' }) {
  return <Sheet visible={visible} title={title} onClose={onCancel} centered><Text style={[t.body, { marginBottom: 24 }]}>{message}</Text>
    <Button title={confirmTitle} onPress={onConfirm} loading={loading} danger /><Button title="Отмена" onPress={onCancel} secondary style={{ marginTop: 8 }} />
  </Sheet>;
}

export const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg }, content: { flex: 1, paddingHorizontal: 16, width: '100%', maxWidth: 800, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 64, marginBottom: 8 },
  button: { minHeight: 50, borderRadius: radii.button, backgroundColor: colors.lavenderDark, alignItems: 'center', justifyContent: 'center', padding: 12 },
  secondary: { backgroundColor: colors.lavenderSoft }, iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  fieldRow: { position: 'relative' }, input: { ...t.body, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.input, padding: 16, minHeight: 52 },
  eye: { position: 'absolute', right: 4, top: 4 },
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, maxHeight: '90%' },
  card: { backgroundColor: colors.white, padding: 16, borderRadius: radii.card, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});