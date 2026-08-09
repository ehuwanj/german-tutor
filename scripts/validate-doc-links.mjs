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
  'docs/11-ux-flows.md',
  'docs/12-service-contracts.md',
  'docs/13-learning-rules.md',
  'docs/14-ai-prompt-and-output-contracts.md',
  'docs/15-cost-metering-and-monetization.md',
  'docs/16-compliance-and-data-protection.md',
  'docs/17-operations-and-content-workflow.md',
  'docs/18-decision-backlog.md',
  'docs/19-implementation-plan.md',
  'docs/20-implementation-prompts.md',
  'docs/adr/001-learning-first-platform.md',
  'docs/adr/002-speaking-first.md',
  'docs/adr/003-learning-only-memory.md',
  'docs/adr/004-phase-1-technology-stack.md',
  'docs/adr/005-api-runtime-and-deployment.md',
  'docs/adr/006-data-jobs-auth-and-realtime-topology.md',
  'docs/adr/007-learning-rules-and-voice-metering.md'
];

const errors = [];

for (const rel of required) {
  if (!fs.existsSync(path.join(root, rel))) {
    errors.push(`Missing required design file: ${rel}`);
  }
}

// Cross-document references must resolve. A stale `docs/NN-...` pointer is the
// most common way this design baseline drifts out of sync with itself.
const docFiles = [
  ...fs.readdirSync(path.join(root, 'docs')).filter((n) => n.endsWith('.md')).map((n) => `docs/${n}`),
  ...fs.readdirSync(path.join(root, 'docs', 'adr')).filter((n) => n.endsWith('.md')).map((n) => `docs/adr/${n}`),
  'README.md',
  'AGENTS.md'
];

const referencePattern = /(?:docs\/(?:adr\/)?[\w.-]+\.md)/g;

for (const rel of docFiles) {
  const body = fs.readFileSync(path.join(root, rel), 'utf8');
  for (const match of new Set(body.match(referencePattern) ?? [])) {
    if (!fs.existsSync(path.join(root, match))) {
      errors.push(`${rel}: references missing file ${match}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Doc validation failed with ${errors.length} problem(s):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(`Validated ${required.length} required design files and cross-references in ${docFiles.length} documents.`);
