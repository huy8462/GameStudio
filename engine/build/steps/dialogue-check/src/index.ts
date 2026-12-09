// T-0056 (EP-DLG-05, MOD-DLG-09; FR-DLG-06): bước dialogue.check toàn game. Đọc data/dialogue/*.json (kiểm dialogue/1),
// kiểm từng cây (check.ts), ghi dialogue/dialogues.json {schema:'dialogues/1', dialogues[], items[]} cho packager
// (runtime.dialogues, runtime.dialogueItems). Có lỗi → result fail, checks ghi {tree, node, code} (ERR-DLG-08).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { validate } from '@gamestudio/schema';

import { checkDialogue, itemsOf, stateSpec, type Dialogue, type Issue } from './check.js';

// T-0083: Web Studio kiểm cây thoại ngay trong editor (FR-DLG-29, ERR-DLG-08) bằng đúng mã bước build.
export { checkDialogue, itemsOf, stateSpec, type Dialogue, type Issue };

export interface DialogueCtx {
  gameDir: string;
  inputs: { data: Record<string, unknown>; files: string[]; params: Record<string, unknown> };
  outDir: string;
}

export class StepDataError extends Error {
  readonly exitCode = 4;
}

export function run(ctx: DialogueCtx): {
  result: 'pass' | 'fail';
  metrics: Record<string, number>;
  checks: { id: string; result: 'pass' | 'fail'; message: string }[];
  warnings: string[];
  summary: string;
} {
  const state = (ctx.inputs.data['/game.json/state'] ?? {}) as Record<string, unknown>;
  const mode = String(ctx.inputs.data['/game.json/features/dialogueMode'] ?? 'static');
  const trees: Dialogue[] = [];
  for (const f of ctx.inputs.files.filter((x) => x.startsWith('data/dialogue/') && x.endsWith('.json')).sort()) {
    const doc = JSON.parse(readFileSync(join(ctx.gameDir, f), 'utf8')) as Record<string, unknown>;
    const errs = validate('dialogue', doc);
    if (errs.length > 0)
      throw new StepDataError(
        `dialogue.check: ${f} sai schema dialogue/1: ${errs[0]?.instancePath} ${errs[0]?.message}`,
      );
    const { $schema: _s, ...tree } = doc;
    trees.push(tree as unknown as Dialogue);
  }
  trees.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const dup = trees.find((t, i) => i > 0 && trees[i - 1]?.id === t.id);
  if (dup) throw new StepDataError(`dialogue.check: cây thoại '${dup.id}' trùng id`);
  const items = itemsOf(trees);
  const spec = stateSpec(state, items);
  const issues: Issue[] = trees.flatMap((t) => checkDialogue(t, spec, mode));
  mkdirSync(join(ctx.outDir, 'dialogue'), { recursive: true });
  writeFileSync(
    join(ctx.outDir, 'dialogue/dialogues.json'),
    `${JSON.stringify({ schema: 'dialogues/1', dialogues: trees, items }, null, 2)}\n`,
  );
  const checks = issues.map((i) => ({
    id: `${i.tree}#${i.node}:${i.code}`,
    result: 'fail' as const,
    message: `ERR-DLG-08 ${i.tree}/${i.node}: ${i.message}`,
  }));
  return {
    result: issues.length > 0 ? 'fail' : 'pass',
    metrics: {
      trees: trees.length,
      nodes: trees.reduce((n, t) => n + Object.keys(t.nodes).length, 0),
      issues: issues.length,
    },
    checks,
    warnings: [],
    summary: `dialogue.check: ${trees.length} cây thoại, ${issues.length} lỗi`,
  };
}
