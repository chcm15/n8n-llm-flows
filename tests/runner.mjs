// Executa os nós Code de um workflow exportado, fora do n8n, na mesma ordem
// das conexões. Simula só o que os nós usam: $input.all(), $env e this.helpers.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

export function loadWorkflow(file) {
  return JSON.parse(fs.readFileSync(path.join(root, 'workflows', file), 'utf8'));
}

export function nodeOrder(workflow) {
  const byName = new Map(workflow.nodes.map((n) => [n.name, n]));
  const targets = new Set(Object.values(workflow.connections).flatMap((c) => c.main.flat().map((t) => t.node)));
  let current = workflow.nodes.find((n) => !targets.has(n.name));
  const order = [];
  while (current) {
    order.push(current);
    const next = workflow.connections[current.name]?.main?.[0]?.[0]?.node;
    current = next ? byName.get(next) : undefined;
  }
  return order;
}

export async function runWorkflow(file, body, { env = {}, helpers = {} } = {}) {
  const workflow = loadWorkflow(file);
  let items = [{ json: { headers: {}, params: {}, query: {}, body } }];
  for (const node of nodeOrder(workflow)) {
    if (node.type !== 'n8n-nodes-base.code') continue;
    const fn = new AsyncFunction('$input', '$env', node.parameters.jsCode);
    const input = items;
    items = await fn.call({ helpers }, { all: () => input }, env);
  }
  return items.map((item) => item.json);
}

export function readExample(kind, name) {
  return JSON.parse(fs.readFileSync(path.join(root, 'examples', kind, name), 'utf8'));
}
