import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createDemoProject } from '../src/engine/demo';

const outPath = resolve(process.cwd(), 'public/demo-project.json');
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(createDemoProject(), null, 2) + '\n', 'utf8');
console.log(`Wrote ${outPath}`);
