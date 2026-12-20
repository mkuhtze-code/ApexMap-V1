import type { SheetOrderComparisonSummary } from '../types/exactRoofing';
import type { DeterministicRoofAuditReport } from './exactRoofingAiBridge';
import {
  runRoofAudit,
  runRoofComparison,
  runRoofLayout,
  type RoofAuditRequest,
  type RoofComparisonRequest,
  type RoofComputeRequest,
  type RoofComputeResponse,
  type RoofLayoutRequest,
  type RoofLayoutResult
} from './roofComputeTasks';

let worker: Worker | null = null;
let workerUnavailable = false;
let nextRequestId = 0;
const pending = new Map<
  number,
  { resolve: (value: any) => void; reject: (reason?: unknown) => void }
>();

function failAllPending(message: string) {
  pending.forEach(({ reject }) => reject(new Error(message)));
  pending.clear();
}

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined' || workerUnavailable) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./roofCompute.worker.ts', import.meta.url), {
      type: 'module'
    });
    worker.onmessage = (event: MessageEvent<RoofComputeResponse>) => {
      const response = event.data;
      const entry = pending.get(response.id);
      if (!entry) return;
      pending.delete(response.id);
      if (response.ok) entry.resolve(response.result);
      else entry.reject(new Error(response.error || 'Roof calculation failed'));
    };
    worker.onerror = () => {
      workerUnavailable = true;
      failAllPending('Roof worker failed');
      worker?.terminate();
      worker = null;
    };
  } catch {
    workerUnavailable = true;
    worker = null;
  }
  return worker;
}

function runSync(request: RoofComputeRequest): unknown {
  if (request.action === 'layout') return runRoofLayout(request.payload);
  if (request.action === 'comparison') return runRoofComparison(request.payload);
  return runRoofAudit(request.payload);
}

function send<T>(action: RoofComputeRequest['action'], payload: unknown): Promise<T> {
  const w = getWorker();
  if (!w) {
    try {
      return Promise.resolve(runSync({ id: 0, action, payload } as RoofComputeRequest) as T);
    } catch (err) {
      return Promise.reject(err);
    }
  }
  const id = ++nextRequestId;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      w.postMessage({ id, action, payload });
    } catch (err) {
      pending.delete(id);
      reject(err);
    }
  });
}

export function requestRoofLayout(payload: RoofLayoutRequest): Promise<RoofLayoutResult> {
  return send<RoofLayoutResult>('layout', payload);
}

export function requestSheetOrderComparison(
  payload: RoofComparisonRequest
): Promise<SheetOrderComparisonSummary | undefined> {
  return send<SheetOrderComparisonSummary | undefined>('comparison', payload);
}

export function requestDeterministicRoofAudit(
  payload: RoofAuditRequest
): Promise<DeterministicRoofAuditReport> {
  return send<DeterministicRoofAuditReport>('audit', payload);
}
