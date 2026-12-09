import assert from 'node:assert/strict';
import { CreateTaskResultV2Schema } from './packages/ext-tasks/src/core/v2/index.ts';
import { cases, seed } from './tasks-matrix.mjs';
const candidate=process.argv[2]==='candidate';
for(const [label,fields,expected] of cases){
  const parsed=CreateTaskResultV2Schema.safeParse({...seed,...fields});
  console.log(JSON.stringify({validator:'Zod',phase:process.argv[2],label,valid:parsed.success,expected}));
  assert.equal(parsed.success,candidate?expected:fields.status!=='unknown',label);
  if(parsed.success && label==='working open result') assert.deepEqual((parsed.data as Record<string,unknown>)['vendor/trace'],{hop:1});
}
