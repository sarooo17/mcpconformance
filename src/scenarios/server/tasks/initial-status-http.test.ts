import { describe, test, expect } from 'vitest';
import http from 'node:http';
import { once } from 'node:events';
import { withRequiredDraftResultFields } from '../../../mock-server/stateless';
import { testContext } from '../../../connection/testing';
import { TasksLifecycleScenario } from './lifecycle';
import { DRAFT_PROTOCOL_VERSION } from '../../../types';

const baseline = process.env.TASK_HTTP_PHASE === 'baseline';

const content = [{ type: 'text', text: 'completed computation' }];
const output = { resultType: 'complete', content };
const stamp = '2026-12-09T08:00:00Z';

async function startServer(initial: Record<string, unknown>) {
  const tasks = new Map<string, Record<string, unknown>>();
  const observed: string[] = [];
  const server = http.createServer(async (req, res) => {
    try {
    let raw = '';
    for await (const chunk of req) raw += chunk.toString();
    const body = JSON.parse(raw);
    expect(req.method).toBe('POST');
    expect(req.headers['mcp-protocol-version']).toBe(DRAFT_PROTOCOL_VERSION);
    expect(req.headers['mcp-method']).toBe(body.method);
    expect(body.params._meta['io.modelcontextprotocol/clientCapabilities'].extensions).toEqual({ 'io.modelcontextprotocol/tasks': {} });
    if (body.method === 'tools/call') expect(req.headers['mcp-name']).toBe(body.params.name);
    if (body.method.startsWith('tasks/')) expect(req.headers['mcp-name']).toBe(body.params.taskId);
    observed.push(body.method);
    let result: any;
    if (body.method === 'server/discover') {
      result = {
        supportedVersions: [DRAFT_PROTOCOL_VERSION],
        capabilities: {
          tools: {},
          extensions: { 'io.modelcontextprotocol/tasks': {} }
        },
        _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'initial-status-probe', version: '1.0.0' } }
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
    const payload = { jsonrpc: '2.0', id: body.id, result: withRequiredDraftResultFields(body.method, result) };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(String(error));
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw Error('Expected TCP address');
  return { url: 'http://127.0.0.1:' + addr.port + '/mcp', observed, close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } };
}

describe('real HTTP: initial task status (ext-tasks #40)', () => {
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
  const selected = baseline ? cases.filter(c => c.label === 'completed with result' || c.label === 'completed missing result') : cases;
  test.each(selected)('$label', async ({ label, initial, expected }) => {
    const server = await startServer(initial);
    try {
    const checks = await new TasksLifecycleScenario().run(
      testContext(server.url, DRAFT_PROTOCOL_VERSION)
    );
    const check = checks.find((c) => c.id === 'sep-2663-result-type-task-on-create');
    // Only the creation verdict is under test here. The other lifecycle
    // requirements refer to slow_compute and are not applicable to all seeds.
    const verdict = baseline ? (expected === 'SUCCESS' ? 'FAILURE' : 'SUCCESS') : expected;
    console.log(JSON.stringify({phase: baseline ? 'baseline' : 'candidate', label, verdict: check?.status, expected: verdict, error: check?.errorMessage, httpRequests: server.observed.length}));
    expect(server.observed.length).toBeGreaterThan(0);
    expect(check?.status, check?.errorMessage).toBe(verdict);
    if (initial.status === 'completed' || initial.status === 'working') {
      expect(checks.filter(c => c.id !== check?.id).every(c => c.status === 'SUCCESS')).toBe(true);
    }
    } finally { await server.close(); }
  });
});
