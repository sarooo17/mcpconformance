import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
function replace(path,before,after){
 const source=readFileSync(path,'utf8');
 assert.equal(source.split(before).length,2,'Unexpected source: '+path);
 writeFileSync(path,source.replace(before,after));
}
replace('.ext-tasks/schema/draft/schema.ts','export type CreateTaskResult = Result &\n  Task & {','export type CreateTaskResult = Result &\n  DetailedTask & {');
replace('.ext-tasks/packages/ext-tasks/src/core/v2/schemas.ts',`const CreateTaskResultV2Schema = openObject({
  ...TaskBaseShape,
  status: TaskStatusV2Schema,
  resultType: z.literal("task"),
  _meta: MetaSchema.optional(),
});`,`const CreateTaskResultV2Schema = z.intersection(
  DetailedTaskV2Schema,
  openObject({
    resultType: z.literal("task"),
    _meta: MetaSchema.optional(),
  }),
);`);
