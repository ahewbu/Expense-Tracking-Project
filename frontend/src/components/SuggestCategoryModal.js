import { View, Text, TextInput, TouchableOpacity, Modal, FlatList, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { useState, useEffect } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { CATEGORY_STYLES, getCategoryStyle } from '../theme/icons';
import { colors, radii, text as t } from '../theme/theme';

const ICON_OPTIONS = [...new Set(Object.values(CATEGORY_STYLES).map((s) => s.icon))];
const COLOR_PALETTE = ['#FF6B6B', '#FFA07A', '#4ECDC4', '#45B7D1', '#98D8C8', '#FFEAA7', '#A29BFE', '#96CEB4', '#DDA0DD', '#F78FB3', '#74B9FF', '#E17055', '#FDCB6E', '#55EFC4', '#00B894', '#E84393', '#FAB1A0', '#FF7675', '#6C5CE7', '#F7DC6F'];

export default function SuggestCategoryModal({
  visible,
  suggestedNewCategory,
  categoryMatch,
  onConfirm,
  onCancel,
  onCreateNew,
  existingCategories = [],
}) {
  const [newCategoryName, setNewCategoryName] = useState(suggestedNewCategory || '');
  const [selectedIcon, setSelectedIcon] = useState('cube-outline');
  const [selectedColor, setSelectedColor] = useState('#6C5CE7');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setNewCategoryName(suggestedNewCategory || '');
      setSelectedIcon('cube-outline');
      setSelectedColor('#6C5CE7');
      setError('');
      setBusy(false);
    }
  }, [visible, suggestedNewCategory]);

  const handleCreate = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) {
      setError('Введите название категории');
      return;
    }

    // Проверка: существует ли уже такая категория (баг №2)
    const exists = existingCategories.some(
      (cat) => cat.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (exists) {
      setError('Такая категория уже есть. Выберите её из списка или введите другое название.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await onCreateNew(trimmed, selectedIcon, selectedColor);
    } catch (e) {
      setError('Не удалось создать категорию');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={100}
      >
        <View style={styles.modal}>
          <Text style={styles.title}>
            {categoryMatch === 'suggested' ? 'Создать новую категорию?' : 'Категория не найдена'}
          </Text>
          <Text style={styles.subtitle}>
            {suggestedNewCategory
              ? `Предлагаем создать "${suggestedNewCategory}"`
              : 'Введите название новой категории'}
          </Text>

          <TextInput
            style={[styles.input, error ? styles.inputError : null]}
            value={newCategoryName}
            onChangeText={(text) => {
              setNewCategoryName(text);
              setError('');
            }}
            placeholder="Название категории"
            autoCapitalize="words"
            autoFocus
            maxLength={100}
          />

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <Text style={styles.iconLabel}>Иконка</Text>
          <FlatList
            data={ICON_OPTIONS}
            numColumns={5}
            keyExtractor={(icon) => icon}
            renderItem={({ item: iconName }) => (
              <TouchableOpacity
                style={[styles.iconOption, selectedIcon === iconName && styles.iconOptionActive]}
                onPress={() => setSelectedIcon(iconName)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={iconName}
                  size={22}
                  color={selectedIcon === iconName ? colors.lavender : colors.textMuted}
                />
              </TouchableOpacity>
            )}
            style={styles.iconGrid}
            disableVirtualization
            initialNumToRender={ICON_OPTIONS.length}
            removeClippedSubviews={false}
          />

          <Text style={styles.iconLabel}>Цвет</Text>
          <View style={styles.colorGrid}>
            {COLOR_PALETTE.map((color) => (
              <TouchableOpacity
                key={color}
                style={[styles.colorOption, selectedColor === color && styles.colorOptionActive]}
                onPress={() => setSelectedColor(color)}
                activeOpacity={0.7}
              >
                <View style={[styles.colorCircle, { backgroundColor: color }]} />
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.buttons}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onCancel}
              disabled={busy}
            >
              <Text style={styles.cancelText}>Отмена</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.createButton, busy && styles.buttonDisabled]}
              onPress={handleCreate}
              disabled={busy || !newCategoryName.trim()}
            >
              <Text style={styles.createText}>
                {busy ? 'Создание...' : 'Создать'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modal: { backgroundColor: colors.surface, borderTopLeftRadius: radii.card, borderTopRightRadius: radii.card, padding: 24, paddingBottom: 32, maxHeight: '90%' },
  title: { ...t.h2, marginBottom: 8 },
  subtitle: { ...t.body, color: colors.textMuted, marginBottom: 20 },
  input: { backgroundColor: colors.bg, borderRadius: radii.button, padding: 16, fontSize: 16, borderWidth: 1, borderColor: colors.border, marginBottom: 8 },
  inputError: { borderColor: colors.terracotta },
  errorText: { ...t.caption, color: colors.terracotta, marginBottom: 12 },
  iconLabel: { ...t.label, marginBottom: 12, marginTop: 8 },
  iconGrid: { maxHeight: 150, marginBottom: 12 },
  iconOption: { width: 56, height: 56, borderRadius: 12, justifyContent: 'center', alignItems: 'center', margin: 4, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border },
  iconOptionActive: { borderColor: colors.lavender, backgroundColor: colors.lavenderSoft },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
  colorOption: { padding: 4, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  colorOptionActive: { borderColor: colors.lavender },
  colorCircle: { width: 32, height: 32, borderRadius: 16 },
  buttons: { flexDirection: 'row', gap: 12 },
  cancelButton: { flex: 1, paddingVertical: 14, borderRadius: radii.button, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  cancelText: { fontFamily: 'Ubuntu_500Medium', fontSize: 14, color: colors.textSecondary },
  createButton: { flex: 1, paddingVertical: 14, borderRadius: radii.button, backgroundColor: colors.lavender, alignItems: 'center' },
  createText: { fontFamily: 'Ubuntu_500Medium', fontSize: 14, color: '#FFFFFF' },
  buttonDisabled: { opacity: 0.5 },
});