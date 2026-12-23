/**
 * Kit check eval (JOV-17678). Re-judges gate-run images K times against their
 * planned kit refs and reports how often each rule blocks. Expectation per
 * image comes from a human read: "clean" images must never block.
 *   KIT_EVAL_DIR=<run dir> KIT_EVAL_K=3 tsx scripts/kit-judge-eval.ts
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { KIT_SHOT_MODEL_PINS } from '@/lib/constants/ai-models';
import { gatewayKitJudge, runKitCheck } from '@/lib/kits/kit-check';
import { pinKit } from '@/lib/kits/lock';
import { planKitShot } from '@/lib/kits/shot';

const dir = process.env.KIT_EVAL_DIR as string;
const K = Number(process.env.KIT_EVAL_K ?? 3);
const cases: Array<{ file: string; shot: string; expect: 'clean' | 'block' }> =
  JSON.parse(
    readFileSync(
      resolve(dir, process.env.KIT_EVAL_CASES ?? 'eval-cases.json'),
      'utf8'
    )
  );
const kit = JSON.parse(readFileSync(resolve(dir, 'kit.json'), 'utf8'));
const shots = JSON.parse(readFileSync(resolve(dir, 'shot-specs.json'), 'utf8'));
const pin = KIT_SHOT_MODEL_PINS['retargeting-hero'];

async function main() {
  let falseBlocks = 0;
  let missedBlocks = 0;
  let errors = 0;
  let runs = 0;
  for (const c of cases) {
    const plan = planKitShot({
      kit,
      pin: pinKit(kit),
      imageModelId: pin.imageModelId,
      shot: shots[c.shot],
    });
    if (!plan.ok)
      throw new Error(`${c.shot}: ${JSON.stringify(plan.violations)}`);
    const image = readFileSync(resolve(dir, 'shots', c.file));
    const row: string[] = [];
    await Promise.all(
      Array.from({ length: K }, async () => {
        runs++;
        try {
          const result = await runKitCheck({
            image,
            elements: plan.elements,
            refs: plan.refs,
            pin,
            judge: gatewayKitJudge,
            fileName: c.file,
          });
          if (result.ok) {
            if (c.expect === 'block') missedBlocks++;
            row.push('pass');
          } else {
            if (c.expect === 'clean') falseBlocks++;
            row.push(result.violations.map(v => v.rule).join('+'));
          }
        } catch (error) {
          errors++;
          row.push(`error:${(error as Error).message.slice(0, 40)}`);
        }
      })
    );
    console.log(c.shot, c.expect, row.join(' | '));
  }
  const cleanRuns = cases.filter(c => c.expect === 'clean').length * K;
  const blockRuns = cases.filter(c => c.expect === 'block').length * K;
  console.log(
    JSON.stringify({
      runs,
      falseBlocks,
      cleanRuns,
      missedBlocks,
      blockRuns,
      judgeErrors: errors,
    })
  );
}
main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
