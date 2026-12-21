import { Ionicons } from '@expo/vector-icons';

const legacyIcons = {
  '🛒': 'cart', '🍽': 'fast-food', '🍔': 'fast-food', '🚗': 'car',
  '🏠': 'home', '📱': 'phone-portrait', '💊': 'medkit', '🛡': 'shield-checkmark',
  '🎬': 'film', '👕': 'shirt', '💄': 'sparkles', '💻': 'laptop',
  '🔧': 'hammer', '📚': 'school', '✈': 'airplane', '🏋': 'fitness',
  '🎁': 'gift', '🧸': 'happy', '🐾': 'paw', '💳': 'card', '📦': 'cube-outline',
};

export function resolveCategoryIcon(value) {
  const name = typeof value === 'string' ? value.trim().replace(/[\uFE0E\uFE0F]/g, '') : '';
  const candidate = Object.hasOwn(legacyIcons, name) ? legacyIcons[name] : name;
  return Object.hasOwn(Ionicons.glyphMap ?? {}, candidate) ? candidate : 'cube-outline';
}
