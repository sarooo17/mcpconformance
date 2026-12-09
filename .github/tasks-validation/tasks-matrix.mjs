export const cases = [
  ['working', { status: 'working' }, true],
  ['cancelled', { status: 'cancelled' }, true],
  ['completed', { status: 'completed', result: { resultType: 'complete', content: [] } }, true],
  ['failed', { status: 'failed', error: { code: -32603, message: 'fixture failure' } }, true],
  ['input_required', { status: 'input_required', inputRequests: { roots: { method: 'roots/list' } } }, true],
  ['completed missing result', { status: 'completed' }, false],
  ['failed missing error', { status: 'failed' }, false],
  ['input_required missing inputRequests', { status: 'input_required' }, false],
  ['completed null', { status: 'completed', result: null }, false],
  ['failed invalid error', { status: 'failed', error: { code: 'bad', message: 2 } }, false],
  ['input_required array', { status: 'input_required', inputRequests: [] }, false],
  ['working open result', { status: 'working', 'vendor/trace': { hop: 1 }, _meta: { trace: 'x' } }, true],
  ['unknown status', { status: 'unknown' }, false]
];
export const seed = { resultType: 'task', taskId: 'task-1', createdAt: '2026-12-09T08:00:00Z', lastUpdatedAt: '2026-12-09T08:00:00Z', ttlMs: null, pollIntervalMs: 100 };
