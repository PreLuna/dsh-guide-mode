export const CRITERION_SCHEMA = { type: 'object', additionalProperties: false, properties: {
  id: { type: 'string', required: true, description: '稳定条目 id，如 C1' }, text: { type: 'string', required: true },
  method: { type: 'string', enum: ['test', 'user', 'review'], required: true }, required: { type: 'boolean', description: '默认 true' },
  check: { type: 'object', additionalProperties: false, properties: {
    kind: { type: 'string', enum: ['node-test', 'npm-test'], required: true }, path: { type: 'string' }, script: { type: 'string' },
  } },
} }
