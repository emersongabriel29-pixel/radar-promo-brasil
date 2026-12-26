// Gate de testes (Fase F, 2026-12-26): roda a suíte e falha somente se
// houver falha NOVA fora de tests/known-failures.json ou se o total de
// falhas passar do baseline conhecido. Assim o CI volta a barrar
// regressão sem exigir zerar de uma vez as falhas pré-existentes — e o
// baseline só pode encolher (catraca): teste conhecido que passar gera
// aviso para remover da lista.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const known = JSON.parse(fs.readFileSync(new URL('../tests/known-failures.json', import.meta.url), 'utf8'));
const knownNames = new Set(known.falhas.map(f => f.teste));
const files = fs.readdirSync(new URL('../tests/', import.meta.url))
  .filter(n => /\.test\.(mjs|js)$/.test(n)).sort().map(n => `tests/${n}`);

const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
process.stdout.write(run.stdout || '');
if (run.stderr) process.stderr.write(run.stderr);

const failing = [...(run.stdout || '').matchAll(/^not ok \d+ - (.+)$/gm)].map(m => m[1].trim());
const unexpected = failing.filter(name => !knownNames.has(name));
const fixed = [...knownNames].filter(name => !failing.includes(name));

console.log(`\n[test-gate] falhas: ${failing.length} (baseline conhecido: ${knownNames.size})`);
if (fixed.length) console.log(`[test-gate] AVISO: passaram e podem sair de known-failures.json: ${fixed.join(' | ')}`);
if (unexpected.length || failing.length > knownNames.size) {
  console.error(`[test-gate] FALHOU — regressão nova: ${unexpected.join(' | ') || 'total acima do baseline'}`);
  process.exit(1);
}
console.log('[test-gate] OK — nenhuma regressão nova.');
