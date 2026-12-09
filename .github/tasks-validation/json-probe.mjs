import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { cases, seed } from './tasks-matrix.mjs';
const schema = JSON.parse(readFileSync('.ext-tasks/schema/draft/schema.json', 'utf8'));
const ajv = new Ajv2020({strict:false, allErrors:true});
addFormats(ajv); ajv.addFormat('byte', true);
const id = 'mcp://tasks-probe/schema.json';
ajv.addSchema({...schema,$id:id});
const validate = ajv.compile({$ref:id+'#/$defs/CreateTaskResult'});
const candidate = process.argv[2] === 'candidate';
for(const [label, fields, expected] of cases){
  const valid = validate({...seed,...fields});
  console.log(JSON.stringify({validator:'JSON Schema',phase:process.argv[2],label,valid,expected}));
  assert.equal(valid,candidate?expected:fields.status!=='unknown',label);
}
