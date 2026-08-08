import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const required = [
  'docs/00-product-spec.md',
  'docs/01-learning-architecture.md',
  'docs/02-ai-tutor-behavior.md',
  'docs/03-learner-memory.md',
  'docs/04-scenario-system.md',
  'docs/05-daily-engagement.md',
  'docs/06-data-model.md',
  'docs/07-platform-architecture.md',
  'docs/08-evaluation-and-analytics.md',
  'docs/09-privacy-and-trust.md',
  'docs/10-mvp-roadmap.md',
  'docs/11-decision-backlog.md',
  'docs/12-ux-flows.md',
  'docs/13-service-contracts.md'
];
let failed = false;
for (const rel of required) {
  if (!fs.existsSync(path.join(root, rel))) {
    console.error(`Missing required design file: ${rel}`);
    failed = true;
  }
}
if (failed) process.exit(1);
console.log(`Validated ${required.length} required design files.`);
