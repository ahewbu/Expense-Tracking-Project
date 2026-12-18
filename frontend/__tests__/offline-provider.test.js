import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
import NetInfo from '@react-native-community/netinfo';
import OfflineProvider from '../src/components/OfflineProvider';
import { getQueue, syncQueue } from '../src/services/offline';
import { subscribeChanges } from '../src/utils/events';

jest.mock('@react-native-community/netinfo', () => ({ addEventListener: jest.fn(), fetch: jest.fn() }));
jest.mock('../src/api/auth', () => ({ getCachedProfile: jest.fn(async () => ({ id: 'owner' })) }));
jest.mock('../src/services/offline', () => ({ getQueue: jest.fn(), syncQueue: jest.fn(), retryQueue: jest.fn() }));
jest.mock('../src/utils/events', () => ({ subscribeChanges: jest.fn() }));
jest.mock('../src/utils/toast', () => ({ showToast: jest.fn() }));

let changeListener;
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  NetInfo.addEventListener.mockImplementation((listener) => {
    listener({ isConnected: true, isInternetReachable: true });
    return jest.fn();
  });
  subscribeChanges.mockImplementation((listener) => { changeListener = listener; return jest.fn(); });
  getQueue.mockResolvedValue([{ state: 'pending', attempts: 0 }]);
});
afterEach(() => { jest.useRealTimers(); });

test('a queue with only failed records does not schedule endless synchronization', async () => {
  syncQueue.mockResolvedValue({ completed: 0, remaining: 1, retryable: false });
  const screen = await render(<OfflineProvider />);
  await waitFor(() => expect(syncQueue).toHaveBeenCalledTimes(1));

  await act(async () => { jest.advanceTimersByTime(90000); });

  expect(syncQueue).toHaveBeenCalledTimes(1);
  await screen.unmount();
});

test('automatic retry waits thirty seconds and stops when attempts are exhausted', async () => {
  syncQueue.mockResolvedValueOnce({ completed: 0, remaining: 1, retryable: true })
    .mockResolvedValue({ completed: 0, remaining: 1, retryable: false });
  const screen = await render(<OfflineProvider />);
  await waitFor(() => expect(syncQueue).toHaveBeenCalledTimes(1));

  await act(async () => { jest.advanceTimersByTime(30000); });
  await waitFor(() => expect(syncQueue).toHaveBeenCalledTimes(2));
  await act(async () => { jest.advanceTimersByTime(90000); });

  expect(syncQueue).toHaveBeenCalledTimes(2);
  await screen.unmount();
});

test('a newly queued operation synchronizes when connectivity is already available', async () => {
  getQueue.mockResolvedValue([]);
  syncQueue.mockResolvedValue({ completed: 1, remaining: 0, retryable: false });
  const screen = await render(<OfflineProvider />);
  await waitFor(() => expect(getQueue).toHaveBeenCalled());
  getQueue.mockResolvedValue([{ state: 'pending', attempts: 0 }]);

  await act(async () => { changeListener('queue'); });

  await waitFor(() => expect(syncQueue).toHaveBeenCalledTimes(1));
  await screen.unmount();
});
