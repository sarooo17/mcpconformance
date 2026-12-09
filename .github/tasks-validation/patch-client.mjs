import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const path='.ext-tasks/packages/ext-tasks/src/client/session.ts';
const before='            initialTask: created,\n            resultCodec: codec,';
const after=`            initialTask: created,
            // A detailed creation response already contains the first snapshot.
            // Legacy handles without the status-specific fields still poll.
            initialDetailedTask: (() => {
              const parsed = DetailedTaskV2Schema.safeParse(created);
              return parsed.success ? parsed.data : undefined;
            })(),
            resultCodec: codec,`;
const source=readFileSync(path,'utf8');
assert.equal(source.split(before).length,2);
writeFileSync(path,source.replace(before,after));
