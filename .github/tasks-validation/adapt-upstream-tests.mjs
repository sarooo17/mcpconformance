import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const mode = process.argv[2];
assert.ok(['compatible','strict'].includes(mode));
const prefix = '.ext-tasks/packages/ext-tasks/src/';
function replace(path,before,after) {
  const full = prefix + path;
  const source = readFileSync(full, 'utf8');
  assert.equal(source.split(before).length,2,'Unexpected source: '+path);
  writeFileSync(full,source.replace(before,after));
}
if (mode === 'compatible') {
  replace('client/v2-input-task.test.ts',
    '          expect(getCalls).toBe(1);\n          await session.close();\n        },\n      ),\n      { numRuns: 9 },',
    '          expect(getCalls).toBe(status === "cancelled" ? 0 : 1);\n          await session.close();\n        },\n      ),\n      { numRuns: 9 },');
} else {
  replace('core/v2/index.test.ts',
    '        const result = asJson({ ...task, resultType: "task" });\n        expect(CreateTaskResultV2Schema.safeParse(result).success).toBe(true);',
    `        const bare = asJson({ ...task, resultType: "task" });
        const detail =
          task.status === "completed" ? { result: {} } :
          task.status === "failed" ? { error: { code: -32603, message: "failed" } } :
          task.status === "input_required" ? { inputRequests: {} } : {};
        const result = asJson({ ...task, ...detail, resultType: "task" });
        expect(CreateTaskResultV2Schema.safeParse(bare).success).toBe(
          task.status === "working" || task.status === "cancelled",
        );
        expect(CreateTaskResultV2Schema.safeParse(result).success).toBe(true);`);
  replace('client/v2-input-task.test.ts',
    '  it("fetches V2 details when task creation is already terminal", async () => {',
    '  it("rejects incomplete terminal creation and consumes a complete terminal snapshot", async () => {');
  replace('client/v2-input-task.test.ts',
    '          const execution = await session.callTool("x");\n          if (status === "completed")',
    `          // The previous contract accepted incomplete terminal handles.
          // Under the proposed strict schema they are rejected, without polling.
          if (status !== "cancelled") {
            try {
              await expect(session.callTool("x")).rejects.toThrow();
              expect(getCalls).toBe(0);
            } finally { await session.close(); }
            return;
          }
          const execution = await session.callTool("x");
          if (status === "completed")`.replace('          if (status === "completed")','          if (String(status) === "completed")'));
  replace('client/v2-input-task.test.ts',
    '          else if (status === "failed")\n            await expect(legacyResult(execution)).rejects.toMatchObject({',
    '          else if (String(status) === "failed")\n            await expect(legacyResult(execution)).rejects.toMatchObject({');
  replace('client/v2-input-task.test.ts',
    '          expect(getCalls).toBe(1);\n          await session.close();\n        },\n      ),\n      { numRuns: 9 },',
    '          expect(getCalls).toBe(0);\n          await session.close();\n        },\n      ),\n      { numRuns: 9 },');
}
