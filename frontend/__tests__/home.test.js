import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Dimensions, StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import HomeScreen from '../src/app/(tabs)/index';
import { getMe } from '../src/api/auth';
import { useOffline } from '../src/components/OfflineProvider';
import { getTransactionPage, updateTransaction } from '../src/api/transactions';

jest.mock('expo-router', () => ({ router: {}, useFocusEffect: jest.fn() }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => '4'), setItem: jest.fn(async () => {}) }));
jest.mock('../src/api/auth', () => ({ getMe: jest.fn(async () => ({ id: 'user', full_name: 'Полина' })) }));
jest.mock('../src/api/transactions', () => ({
  getTransactionPage: jest.fn(),
  updateTransaction: jest.fn(async () => ({})),
  getInsightsSnapshot: jest.fn(async () => ({})),
  errorMessage: (error) => error.message,
}));
jest.mock('../src/components/OfflineProvider', () => ({ useOffline: jest.fn() }));
jest.mock('../src/components/AddExpenseModal', () => () => null);
jest.mock('../src/components/Coachmark', () => ({ message, onDismiss }) => {
  const { Pressable, Text } = require('react-native');
  return <Pressable onPress={onDismiss} accessibilityLabel="Закрыть подсказку"><Text>{message}</Text></Pressable>;
});
jest.mock('../src/components/InsightsModal', () => () => null);

const layoutCards = (ui, height) =>
  fireEvent(ui.getByTestId('home-cards'), 'layout', { nativeEvent: { layout: { height } } });

const page = { items: [{
  id: 'expense',
  description: 'Кофе',
  amount: 230,
  status: 'confirmed',
  transaction_date: '2026-12-16T12:00:00Z',
}] };

beforeEach(() => {
  Dimensions.set({ window: { width: 390, height: 844, scale: 3, fontScale: 1 } });
  AsyncStorage.getItem.mockReset().mockResolvedValue('4');
  AsyncStorage.setItem.mockClear();
  getMe.mockReset().mockResolvedValue({ id: 'user', full_name: 'Полина' });
  useOffline.mockReturnValue({ online: true, rows: [] });
  getTransactionPage.mockReset();
  getTransactionPage.mockResolvedValue(page);
});

test('loads recent expenses on mount before any tab focus callback', async () => {
  const ui = await render(<HomeScreen />);
  await layoutCards(ui, 360);

  expect(await ui.findByText('Кофе')).toBeTruthy();
  expect(getTransactionPage).toHaveBeenCalledTimes(1);
  expect(getTransactionPage).toHaveBeenCalledWith({ limit: 3 });
  expect(ui.queryByText('Все')).toBeNull();
  expect(ui.getByLabelText('Все траты')).toBeTruthy();
});

test('offers a retry instead of showing an empty history when the first request fails', async () => {
  getTransactionPage.mockRejectedValueOnce(new Error('Ошибка загрузки'));
  const ui = await render(<HomeScreen />);
  expect(await ui.findByText('Ошибка загрузки')).toBeTruthy();
  expect(ui.queryByText('Пока расходов нет')).toBeNull();

  await layoutCards(ui, 360);
  await fireEvent.press(ui.getByLabelText('Ошибка загрузки. Повторить загрузку'));
  expect(await ui.findByText('Кофе')).toBeTruthy();
});

test('opens the queue and allows retry after connectivity returns', async () => {
  const retry = jest.fn().mockResolvedValue();
  const rows = [{ client_operation_id: 'queued', text: 'Чай 100', error: 'Сервер недоступен' }];
  useOffline.mockReturnValue({ online: false, rows, retry });
  const ui = await render(<HomeScreen />);
  await fireEvent.press(ui.getByLabelText('Нет подключения'));
  expect(ui.queryByLabelText('Повторить синхронизацию')).toBeNull();

  useOffline.mockReturnValue({ online: true, rows, retry });
  await ui.rerender(<HomeScreen />);
  await fireEvent.press(ui.getByLabelText('Закрыть'));
  await fireEvent.press(ui.getByLabelText('Траты в очереди'));
  expect(ui.getByText('Чай 100')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('Повторить синхронизацию'));
  expect(retry).toHaveBeenCalledTimes(1);
});

test('shows onboarding once per account even if the user leaves without completing it', async () => {
  const visits = new Map();
  AsyncStorage.getItem.mockImplementation(async (key) => visits.get(key) ?? null);
  AsyncStorage.setItem.mockImplementation(async (key, value) => { visits.set(key, value); });

  const message = 'Запиши первую трату, например — Кофе 300 рублей';
  const firstVisit = await render(<HomeScreen />);
  expect(await firstVisit.findByText(message)).toBeTruthy();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('onboarding-user', '4');
  await firstVisit.unmount();

  const returnVisit = await render(<HomeScreen />);
  await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalledTimes(2));
  expect(returnVisit.queryByText(message)).toBeNull();
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  await returnVisit.unmount();

  getMe.mockResolvedValue({ id: 'other-user', full_name: 'Анна' });
  const otherAccount = await render(<HomeScreen />);
  expect(await otherAccount.findByText(message)).toBeTruthy();
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('onboarding-other-user', '4');
});

test('keeps three expenses at normal heights and grows them only when there is room', async () => {
  getTransactionPage.mockResolvedValue({ items: ['Кофе', 'Чай', 'Вода'].map((description, index) => ({
    ...page.items[0], description, id: String(index),
  })) });
  const ui = await render(<HomeScreen />);
  const getRowHeights = () => ui.queryAllByLabelText(/^(Кофе|Чай|Вода), /).map((card) => StyleSheet.flatten(card.props.style).minHeight);
  const getInsightLines = () => ui.getByText('Начни добавлять траты — ИИ проанализирует их').props.numberOfLines;

  await layoutCards(ui, 360);
  expect(await ui.findByText('Вода')).toBeTruthy();
  const compactHeights = getRowHeights();
  expect(compactHeights).toHaveLength(3);
  expect(getInsightLines()).toBe(2);

  await layoutCards(ui, 470);
  expect(getRowHeights()).toHaveLength(3);
  expect(getRowHeights().every((height) => height > compactHeights[0])).toBe(true);
  expect(getInsightLines()).toBe(4);

  await layoutCards(ui, 820);
  expect(getRowHeights()).toEqual([70, 70, 70]);
  expect(getInsightLines()).toBe(4);

  await layoutCards(ui, 280);
  expect(getRowHeights()).toHaveLength(2);
  expect(getInsightLines()).toBe(1);
  expect(ui.getByLabelText('Записать расход голосом')).toBeTruthy();
  expect(ui.getByLabelText('Ввести текстом')).toBeTruthy();
});

test('shows the remaining steps as the user records and confirms an expense during the first visit', async () => {
  AsyncStorage.getItem.mockResolvedValue(null);
  getTransactionPage.mockResolvedValue({ items: [{ ...page.items[0], status: 'pending' }] });
  const ui = await render(<HomeScreen />);
  await layoutCards(ui, 360);
  expect(await ui.findByText('Запиши первую трату, например — Кофе 300 рублей')).toBeTruthy();

  await fireEvent.press(ui.getByLabelText('Ввести текстом'));
  expect(await ui.findByText('Подтверди трату двойным тапом по галочке')).toBeTruthy();
  await fireEvent.press(ui.getByLabelText('Подтвердить расход двойным нажатием'));
  await fireEvent.press(ui.getByLabelText('Нажмите ещё раз для подтверждения'));
  expect(updateTransaction).toHaveBeenLastCalledWith('expense', { status: 'confirmed' });
  expect(await ui.findByText(/При долгом нажатии/)).toBeTruthy();

  await fireEvent.press(ui.getByLabelText('Закрыть подсказку'));
  expect(ui.queryByText(/При долгом нажатии/)).toBeNull();
});
