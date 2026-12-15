import { useEffect, useState } from 'react';
import {
  OfflineQueueItem,
  OfflineSaveError,
  readOfflineQueue,
  readSaveError,
  subscribeOfflineQueue
} from '../lib/offlineQueue';

export function useOfflineQueue(): {
  items: OfflineQueueItem[];
  saveError: OfflineSaveError | null;
} {
  const [items, setItems] = useState<OfflineQueueItem[]>(() => readOfflineQueue());
  const [saveError, setSaveError] = useState<OfflineSaveError | null>(() => readSaveError());

  useEffect(() => {
    const refresh = () => {
      setItems(readOfflineQueue());
      setSaveError(readSaveError());
    };
    refresh();
    return subscribeOfflineQueue(refresh);
  }, []);

  return { items, saveError };
}
