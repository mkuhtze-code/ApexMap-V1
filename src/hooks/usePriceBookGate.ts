import { useSyncExternalStore } from 'react';
import {
  getPriceBookRuntime,
  subscribePriceBookRuntime,
  type PriceBookRuntime
} from '../utils/priceBookGate';

/** Current shared price book load state and catalogue for gates and stamps. */
export function usePriceBookRuntime(): PriceBookRuntime {
  return useSyncExternalStore(
    subscribePriceBookRuntime,
    getPriceBookRuntime,
    getPriceBookRuntime
  );
}
