import assert from 'node:assert/strict';
import { connectStateless } from '../../src/connection/stateless';
import { DRAFT_PROTOCOL_VERSION } from '../../src/types';
import { TasksLifecycleScenario } from '../../src/scenarios/server/tasks/lifecycle';
import { testContext } from '../../src/connection/testing';
const url = process.env.MCPKIT_URL ?? 'http://127.0.0.1:8080/mcp';
const conn = await connectStateless(url,DRAFT_PROTOCOL_VERSION,{capabilities:{extensions:{'io.modelcontextprotocol/tasks':{}},elicitation:{},sampling:{},roots:{}}});
let ready = false;
for(let i=0;i<60;i++){
  try { const discovered = await conn.request('server/discover'); console.log('SDK discovery',JSON.stringify(discovered)); ready=true; break; }
  catch { await new Promise(r=>setTimeout(r,500)); }
}
assert.ok(ready,'SDK never became ready');
try {
 const seed=await conn.request<Record<string,unknown>>('tools/call',{name:'slow_compute',arguments:{seconds:0,label:'initial-status-diagnostic'}});
 console.log('SDK initial response',JSON.stringify(seed));
 if(seed.resultType==='task'){
   assert.equal(typeof seed.taskId,'string');
   const fetched=await conn.request<Record<string,unknown>>('tasks/get',{taskId:seed.taskId});
   console.log('SDK fetched response',JSON.stringify(fetched));
   console.log('SDK initial completed detail',JSON.stringify({status:seed.status,hasResult:Object.hasOwn(seed,'result'),fetchedStatus:fetched.status,fetchedHasResult:Object.hasOwn(fetched,'result')}));
   if(seed.status==='completed'){assert.equal(fetched.status,'completed');assert.ok(fetched.result);}
 } else { assert.equal(seed.resultType,'complete'); assert.ok(Array.isArray(seed.content)); }
} finally { await conn.close(); }
const checks=await new TasksLifecycleScenario().run(testContext(url,DRAFT_PROTOCOL_VERSION));
console.log('SDK lifecycle checks',JSON.stringify(checks.map(c=>({id:c.id,status:c.status,error:c.errorMessage,details:c.details}))));
assert.equal(checks.find(c=>c.id==='sep-2663-result-type-task-on-create')?.status,'SUCCESS');
