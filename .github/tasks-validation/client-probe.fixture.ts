import { describe, expect, it } from "vitest";
import { withTasks } from "./index.js";
import { FakePort, asJson, expectRecord } from "../../test-support/client/fake-port.js";

const base = {
  taskId: "initial-task",
  createdAt: "2026-12-09T08:00:00Z",
  lastUpdatedAt: "2026-12-09T08:00:00Z",
  ttlMs: null,
  pollIntervalMs: 1,
};
const result = { resultType: "complete", content: [{ type: "text", text: "done" }] };
const error = { code: -32603, message: "fixture protocol failure", data: { trace: "x" } };
const inputRequests = { roots: { method: "roots/list" } };
const strict = process.env.TASK_SEED_PHASE === "strict";
const optimized = strict || process.env.TASK_SEED_PHASE === "optimized";

describe("initial task state dispatch trace", () => {
  const cases = [
    { label: "completed inline", status: "completed", detail: { result }, terminal: "completed", inline: true },
    { label: "failed inline", status: "failed", detail: { error }, terminal: "failed", inline: true },
    { label: "cancelled", status: "cancelled", detail: {}, terminal: "cancelled", inline: true },
    { label: "input_required inline", status: "input_required", detail: { inputRequests }, terminal: "completed", inline: true },
    { label: "working", status: "working", detail: {}, terminal: "completed", inline: false },
    { label: "legacy completed handle", status: "completed", detail: {}, terminal: "completed", inline: false },
    { label: "legacy failed handle", status: "failed", detail: {}, terminal: "failed", inline: false },
    { label: "legacy input_required handle", status: "input_required", detail: {}, terminal: "completed", inline: false },
    { label: "tool error inline", status: "completed", detail: { result: { ...result, isError: true } }, terminal: "completed", inline: true },
  ];
  it.each(cases)("$label", async (c) => {
    const port = new FakePort({ generation: "v2", capabilities: {} });
    let updated = false;
    let inputCalls = 0;
    const finalResult = "result" in c.detail ? c.detail.result : result;
    port.dispatchHandler = async (request) => {
      const rpc = expectRecord(request);
      if (rpc.method === "tools/call") {
        return { kind: "result", result: asJson({ ...base, resultType: "task", status: c.status, ...c.detail }) };
      }
      if (rpc.method === "tasks/update") {
        updated = true;
        expect(rpc.params).toMatchObject({ taskId: base.taskId, inputResponses: { roots: { roots: [] } } });
        return { kind: "result", result: { resultType: "complete" } };
      }
      if (rpc.method === "tasks/get") {
        if (c.status === "input_required" && !updated)
          return { kind: "result", result: asJson({ ...base, resultType: "complete", status: "input_required", inputRequests }) };
        return { kind: "result", result: asJson({
          ...base, resultType: "complete", status: c.terminal,
          ...(c.terminal === "completed" ? { result: finalResult } : c.terminal === "failed" ? { error } : {}),
        }) };
      }
      throw new Error("unexpected method " + String(rpc.method));
    };
    const session = withTasks(port, {
      tools: { currentTool: () => undefined },
      onInputRequest: async () => { inputCalls++; return { roots: [] } as never; },
    });
    try {
      if (strict && c.label.startsWith("legacy ")) {
        await expect(session.callTool("probe")).rejects.toThrow();
        expect(port.requests.map((request) => expectRecord(request).method)).toEqual(["tools/call"]);
        console.log(JSON.stringify({ phase: "strict", label: c.label, rejected: true }));
        return;
      }
      const execution = await session.callTool("probe");
      const outcome = await execution.result();
      const methods = port.requests.map((request) => expectRecord(request).method);
      const expected = c.status === "input_required"
        ? (optimized && c.inline ? ["tools/call","tasks/update","tasks/get"] : ["tools/call","tasks/get","tasks/update","tasks/get"])
        : (optimized && c.inline ? ["tools/call"] : ["tools/call","tasks/get"]);
      console.log(JSON.stringify({ phase: strict ? "strict" : optimized ? "optimized" : "baseline", label: c.label, methods, outcome: outcome.status, inputCalls }));
      expect(methods).toEqual(expected);
      expect(outcome).toMatchObject({ status: c.terminal });
      if(c.terminal === "completed") expect(outcome).toMatchObject({ result: finalResult });
      if(c.terminal === "failed") expect(outcome).toMatchObject({ error });
      expect(inputCalls).toBe(c.status === "input_required" ? 1 : 0);
    } finally { await session.close(); }
  });
});
