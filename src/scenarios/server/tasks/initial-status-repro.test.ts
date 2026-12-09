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

function mockServer(includeResult: boolean) {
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
          tasks.set(taskId, { ...task, status: 'completed', result: output });
          result = { resultType: 'task', ...task, status: 'completed', ...(includeResult ? { result: output } : {}) };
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

describe('reproduction: initial completed task (ext-tasks #40)', () => {
  test.each([true, false])('inline result present=%s', async (includeResult) => {
    const checks = await new TasksLifecycleScenario().run(
      testContext(mockServer(includeResult), DRAFT_PROTOCOL_VERSION)
    );
    const check = checks.find((c) => c.id === 'sep-2663-result-type-task-on-create');
    console.log(JSON.stringify({ includeResult, check, otherChecks: checks.filter((c) => c.id !== check?.id).map((c) => ({ id: c.id, status: c.status, errorMessage: c.errorMessage })) }, null, 2));
    expect(check?.details?.status).toBe('completed');
    expect(check?.status).toBe(includeResult ? 'FAILURE' : 'SUCCESS');
    if (includeResult) expect(check?.errorMessage).toContain('MUST NOT carry `result`');
  });
});
