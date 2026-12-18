import { useEffect, useId, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors, gradients } from '../theme/theme';
import { useReducedMotion } from './ui';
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
      position: 'absolute', width: 120 + i * 70, height: 120 + i * 70, borderRadius: 160, opacity: .13,
      top: i * 180 - 60, left: i % 2 ? -80 : 140,
      transform: [{ translateX: Animated.add(drift.interpolate({ inputRange: [0, 1], outputRange: [0, i % 2 ? -40 : 40] }), scrollX ? Animated.multiply(scrollX, -.03) : 0) },
        { translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [0, 30] }) }],
    }}><Svg width="100%" height="100%" viewBox="0 0 100 100">
      <Defs><RadialGradient id={gradientId + '-' + i} cx="50%" cy="50%" r="50%"><Stop offset="0%" stopColor={colors.white} stopOpacity={.9} /><Stop offset="100%" stopColor={colors.white} stopOpacity={0} /></RadialGradient></Defs>
      <Circle cx="50" cy="50" r="50" fill={'url(#' + gradientId + '-' + i + ')'} />
    </Svg></Animated.View>)}
    {children}
  </LinearGradient>;
}
