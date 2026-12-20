import { useEffect, useId, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors, gradients } from '../theme/theme';
import { useReducedMotion } from './ui';

// ─── НАСТРОЙКИ КРУГОВ ──────────────────────────────────────────────
// РАЗМЕР каждого круга в px (индекс 0, 1, 2). Меняй числа здесь:
// пример крупнее: [160, 240, 320]; пример мельче: [90, 140, 190]
const ORB_SIZES = [300, 400, 500];
// Цвет каждого круга (HEX или colors.*):
const ORB_COLORS = ['#ffffff', '#ffffff', '#ffffff'];
// Прозрачность кругов (0–1): больше значение — заметнее круги.
const ORB_OPACITY = 0.2;
// ───────────────────────────────────────────────────────────────────

export default function Orbs({ children, style, scrollX }) {
  const drift = useRef(new Animated.Value(0)).current;
  const gradientId = useId().replace(/:/g, '');
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(drift, { toValue: 1, duration: 7000, useNativeDriver: true }),
      Animated.timing(drift, { toValue: 0, duration: 7000, useNativeDriver: true }),
    ]));
    animation.start(); return () => animation.stop();
  }, [reduced]);
  return <LinearGradient colors={gradients.ai} style={[{ overflow: 'hidden' }, style]}>
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.aiOverlay }]} />
    {[0, 1, 2].map((i) => <Animated.View pointerEvents="none" key={i} style={{
      position: 'absolute', width: ORB_SIZES[i], height: ORB_SIZES[i], borderRadius: ORB_SIZES[i] / 2, opacity: ORB_OPACITY,
      top: i * 180 - 60, left: i % 2 ? -80 : 140,
      transform: [{ translateX: Animated.add(drift.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? -40 : 40] }), scrollX ? Animated.multiply(scrollX, -.03) : 0) },
        { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 30] }) }],
    }}><Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs><RadialGradient id={gradientId + '-' + i} cx="50%" cy="50%" r="50%">
        <Stop offset="0%" stopColor={ORB_COLORS[i] || ORB_COLORS[0]} stopOpacity={.9} />
        <Stop offset="100%" stopColor={ORB_COLORS[i] || ORB_COLORS[0]} stopOpacity={0} />
      </RadialGradient></Defs>
      <Circle cx="50" cy="50" r="50" fill={'url(#' + gradientId + '-' + i + ')'} />
    </Svg></Animated.View>)}
    {children}
  </LinearGradient>;
}