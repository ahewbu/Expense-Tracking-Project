import { View, Text, FlatList, TouchableOpacity, RefreshControl, StyleSheet } from 'react-native';
import { useFocusEffect, router } from 'expo-router';
import { useState, useCallback, useRef } from 'react';
import { getTransactions, deleteTransaction, updateTransaction } from '../../api/transactions';
import TransactionCard from '../../components/TransactionCard';
import ActionModal from '../../components/ActionModal';
import { showToast } from '../../utils/toast';
import { colors, radii, text as t } from '../../theme/theme';

export default function TransactionsScreen() {
  const [transactions, setTransactions] = useState([]);
  const [refreshing, setRefreshing] = useState(false);
  const [actionModal, setActionModal] = useState({ visible: false, transaction: null });
  const [pendingConfirmId, setPendingConfirmId] = useState(null);

  const lastTapTime = useRef(0);

  useFocusEffect(
    useCallback(() => {
      loadTransactions();
    }, [])
  );

  const loadTransactions = async () => {
    try {
      const data = await getTransactions();
      setTransactions(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error('Ошибка загрузки транзакций:', e);
      showToast('error', 'Не удалось загрузить траты');
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadTransactions();
    setRefreshing(false);
  };

  const handleTransactionPress = (item) => {
    if (item.status !== 'pending') return;
    const now = Date.now();
    if (now - lastTapTime.current < 1000 && pendingConfirmId === item.id) {
      handleConfirm(item);
    } else {
      setPendingConfirmId(item.id);
      lastTapTime.current = now;
      setTimeout(() => setPendingConfirmId(null), 1000);
    }
  };

  const handleConfirm = async (transaction) => {
    try {
      await updateTransaction(transaction.id, { status: 'confirmed' });
      setPendingConfirmId(null);
      await loadTransactions();
      showToast('success', 'Трата подтверждена');
    } catch (e) {
      console.error('Ошибка подтверждения:', e);
      showToast('error', 'Не удалось подтвердить трату');
    }
  };

  const handleLongPress = (item) => {
    setActionModal({ visible: true, transaction: item });
  };

  const handleEdit = (item) => {
    router.push({
      pathname: '/edit-expense',
      params: {
        id: item.id,
        amount: String(item.amount),
        category_id: item.category_id,
        description: item.description,
        transaction_date: item.transaction_date,
      },
    });
    setActionModal({ visible: false, transaction: null });
  };

  const handleDelete = async (transactionId) => {
    try {
      await deleteTransaction(transactionId);
      setActionModal({ visible: false, transaction: null });
      await loadTransactions();
      showToast('success', 'Трата удалена');
    } catch (e) {
      console.error('Ошибка удаления:', e);
      showToast('error', 'Не удалось удалить трату');
    }
  };

  const renderTransaction = ({ item }) => (
    <TouchableOpacity
      onPress={() => handleTransactionPress(item)}
      onLongPress={() => handleLongPress(item)}
      delayLongPress={500}
      activeOpacity={0.7}
    >
      <TransactionCard
        description={item.description}
        categoryName={item.category_name || 'Прочее'}
        date={item.transaction_date}
        amount={item.amount}
        status={item.status}
        isReadyToConfirm={pendingConfirmId === item.id}
        icon={item.category_icon}
        color={item.category_color}
      />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Все траты</Text>
      </View>

      {/* ФИКС ВЕБА: отключена виртуализация */}
      <FlatList
        data={transactions}
        keyExtractor={(item) => item.id}
        renderItem={renderTransaction}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={<Text style={styles.empty}>Пока нет трат</Text>}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        disableVirtualization
        initialNumToRender={transactions.length || 1}
        removeClippedSubviews={false}
      />

      <ActionModal
        visible={actionModal.visible}
        title={actionModal.transaction?.description || ''}
        onClose={() => setActionModal({ visible: false, transaction: null })}
        onEdit={() => handleEdit(actionModal.transaction)}
        onDelete={() => handleDelete(actionModal.transaction?.id)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: { paddingHorizontal: 24, paddingVertical: 20 },
  title: { ...t.h1 },
  listContent: { paddingHorizontal: 24, paddingBottom: 100 },
  empty: { ...t.body, color: colors.textMuted, textAlign: 'center', paddingVertical: 40 },
});