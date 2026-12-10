// Regrava as saídas esperadas dos exemplos com o LLM simulado.
// Revise o diff antes de commitar: a saída esperada é o contrato.
import fs from 'node:fs';
import path from 'node:path';
import { root, runWorkflow } from '../tests/runner.mjs';

const kinds = { triagem: 'triagem-tickets.json', extracao: 'extracao-orcamento.json' };
for (const [kind, file] of Object.entries(kinds)) {
  const dir = path.join(root, 'examples', kind);
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.entrada.json'))) {
    const body = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const [saida] = await runWorkflow(file, body);
    const target = path.join(dir, name.replace('.entrada.json', '.saida.json'));
    fs.writeFileSync(target, `${JSON.stringify(saida, null, 2)}\n`);
    console.log(`gerado: examples/${kind}/${path.basename(target)}`);
  }
}
