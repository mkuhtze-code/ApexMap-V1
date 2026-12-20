import {
  runRoofAudit,
  runRoofComparison,
  runRoofLayout,
  type RoofComputeRequest,
  type RoofComputeResponse
} from './roofComputeTasks';

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<RoofComputeRequest>) => void) | null;
  postMessage: (message: RoofComputeResponse) => void;
};

workerScope.onmessage = (event) => {
  const request = event.data;
  try {
    let result: unknown;
    if (request.action === 'layout') result = runRoofLayout(request.payload);
    else if (request.action === 'comparison') result = runRoofComparison(request.payload);
    else result = runRoofAudit(request.payload);
    workerScope.postMessage({ id: request.id, ok: true, result });
  } catch (err) {
    workerScope.postMessage({
      id: request.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Roof calculation failed'
    });
  }
};
