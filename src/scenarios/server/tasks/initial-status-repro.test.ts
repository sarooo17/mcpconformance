import { describe, test, expect, afterEach } from 'vitest';
import { testContext } from '../../../connection/testing';
import { TasksLifecycleScenario } from './lifecycle';
import { DRAFT_PROTOCOL_VERSION } from '../../../types';

const realFetch = global.fetch;
afterEach(() => {
  global.fetch = realFetch;
});

const content = [{ type: 'text', text: 'completed computation' }];
const output = { resultType: 'complete', content };
const stamp = '2026-12-09T08:00:00Z';

function mockServer(initial: Record<string, unknown>) {
  const tasks = new Map<string, Record<string, unknown>>();
  global.fetch = (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    let result: any;
    if (body.method === 'server/discover') {
      result = {
        supportedVersions: [DRAFT_PROTOCOL_VERSION],
        capabilities: {
          tools: {},
          extensions: { 'io.modelcontextprotocol/tasks': {} }
        },
        serverInfo: { name: 'initial-status-probe', version: '1.0.0' }
      };
    } else if (body.method === 'tools/list') {
      result = { tools: [] };
    } else if (body.method === 'tools/call') {
      const { name, arguments: args } = body.params;
      if (name === 'greet') {
        result = { resultType: 'complete', content: [{ type: 'text', text: 'Hello, World!' }] };
      } else {
        const taskId = args?.label ?? name;
        const task = { taskId, createdAt: stamp, lastUpdatedAt: stamp, ttlMs: 60000, pollIntervalMs: 100 };
        if (taskId === 'lifecycle-create') {
          const status = initial.status;
          const terminal = status === 'failed'
            ? { status: 'failed', error: { code: -32603, message: 'fixture protocol error' } }
            : status === 'cancelled'
              ? { status: 'cancelled' }
              : { status: 'completed', result: output };
          tasks.set(taskId, { ...task, ...terminal });
          result = { resultType: 'task', ...task, ...initial };
        } else {
          const terminal = name === 'protocol_error_job'
            ? { status: 'failed', error: { code: -32603, message: 'fixture protocol error' } }
            : taskId === 'lifecycle-cancel'
              ? { status: 'cancelled' }
              : { status: 'completed', result: name === 'failing_job' ? { ...output, isError: true } : output };
          tasks.set(taskId, { ...task, ...terminal });
          result = { resultType: 'task', ...task, status: 'working' };
        }
      }
    } else if (body.method === 'tasks/get') {
      result = { resultType: 'complete', ...tasks.get(body.params.taskId) };
    } else if (body.method === 'tasks/cancel') {
      result = { resultType: 'complete' };
    } else {
      throw new Error('Unexpected request: ' + body.method);
    }
    const payload = { jsonrpc: '2.0', id: body.id, result };
    return {
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => payload,
      text: async () => JSON.stringify(payload)
    } as unknown as Response;
  }) as typeof fetch;
  return 'http://mock-initial-status.local';
}

describe('candidate: initial task status (ext-tasks #40)', () => {
  const cases: { label: string; initial: Record<string, unknown>; expected: string }[] = [
    { label: 'working', initial: { status: 'working' }, expected: 'SUCCESS' },
    { label: 'cancelled', initial: { status: 'cancelled' }, expected: 'SUCCESS' },
    { label: 'completed with result', initial: { status: 'completed', result: output }, expected: 'SUCCESS' },
    { label: 'failed with error', initial: { status: 'failed', error: { code: -32603, message: 'fixture protocol error' } }, expected: 'SUCCESS' },
    { label: 'input_required with inputRequests', initial: { status: 'input_required', inputRequests: { roots: { method: 'roots/list' } } }, expected: 'SUCCESS' },
    { label: 'completed missing result', initial: { status: 'completed' }, expected: 'FAILURE' },
    { label: 'failed missing error', initial: { status: 'failed' }, expected: 'FAILURE' },
    { label: 'input_required missing inputRequests', initial: { status: 'input_required' }, expected: 'FAILURE' },
    { label: 'completed null result', initial: { status: 'completed', result: null }, expected: 'FAILURE' },
    { label: 'failed malformed error', initial: { status: 'failed', error: { code: 'bad', message: 2 } }, expected: 'FAILURE' },
    { label: 'input_required array', initial: { status: 'input_required', inputRequests: [] }, expected: 'FAILURE' },
    { label: 'unknown status', initial: { status: 'unknown' }, expected: 'FAILURE' },
    { label: 'working with extension field', initial: { status: 'working', 'vendor/trace': { hop: 1 } }, expected: 'SUCCESS' }
  ];
  test.each(cases)('$label', async ({ initial, expected }) => {
    const checks = await new TasksLifecycleScenario().run(
      testContext(mockServer(initial), DRAFT_PROTOCOL_VERSION)
    );
    const check = checks.find((c) => c.id === 'sep-2663-result-type-task-on-create');
    // Only the creation verdict is under test here. The other lifecycle
    // requirements refer to slow_compute and are not applicable to all seeds.
    expect(check?.status, check?.errorMessage).toBe(expected);
    if (initial.status === 'completed' || initial.status === 'working') {
      expect(checks.filter(c => c.id !== check?.id).every(c => c.status === 'SUCCESS')).toBe(true);
    }
  });
});
