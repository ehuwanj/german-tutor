import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const scenarioDir = path.join(root, 'content', 'scenarios');
const required = [
  'scenarioKey','version','titleDe','titleZh','domain','cefrMin','cefrMax',
  'estimatedMinutes','learnerRole','tutorRole','setting','objectives',
  'successCriteria','minMeaningfulSpokenTurns','targetSkillKeys'
];
let count = 0;
for (const name of fs.readdirSync(scenarioDir).filter(n => n.endsWith('.json'))) {
  const p = path.join(scenarioDir, name);
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  for (const key of required) {
    if (!(key in data)) throw new Error(`${name}: missing ${key}`);
  }
  if (data.minMeaningfulSpokenTurns < 3) throw new Error(`${name}: speaking minimum too low`);
  count++;
}
console.log(`Validated ${count} scenario definitions.`);
