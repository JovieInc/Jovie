import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  ArtDirectionSchema,
  buildDesignRefContext,
} from '@/lib/agent-os/design-reference-corpus/refs-context';
import { designRefsDir, loadCorpus, loadDirections } from './design-refs-store';

const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

const frameSchema = z.object({
  still: z.string(),
  nodeId: z.string(),
  penFile: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const bindingsSchema = z.object({
  routes: z.record(
    z.string(),
    z.object({
      scope: z.string(),
      approved: z.object({ by: z.string() }).optional(),
      viewports: z.record(z.string(), z.array(frameSchema)).default({}),
    })
  ),
});

const certScreensSchema = z.object({
  screens: z.record(z.string(), z.object({ route: z.string() })),
});

const manifestSchema = z.object({
  schema: z.literal('jovie.design-ref-pack/v1'),
  surface: z.string(),
  screens: z
    .array(
      z.object({
        route: z.string(),
        path: z.string(),
        sha256: z.string(),
        nodeId: z.string(),
        penFile: z.string(),
      })
    )
    .min(1),
  tokens: z.object({ path: z.string(), sha256: z.string() }),
  direction: ArtDirectionSchema,
  references: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      url: z.string().optional(),
    })
  ),
});

export function buildRefPack(root: string, surface: string, route?: string) {
  const refs = designRefsDir(root);
  const context = buildDesignRefContext(
    loadCorpus(refs),
    loadDirections(refs),
    {
      surface,
    }
  );
  if (!context.direction) {
    throw new Error(`no-active-direction: ${surface}`);
  }

  const bindings = bindingsSchema.parse(
    JSON.parse(
      readFileSync(join(root, 'docs/design-system/pen-bindings.json'), 'utf8')
    )
  );
  const cert = certScreensSchema.parse(
    JSON.parse(
      readFileSync(join(root, 'docs/design-system/cert-screens.json'), 'utf8')
    )
  );
  const surfaceRoutes = new Set(
    Object.entries(cert.screens)
      .filter(([name]) => name.split('/').includes(surface))
      .map(([, screen]) => screen.route)
  );
  const screens = Object.entries(bindings.routes)
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
    .flatMap(([boundRoute, binding]) => {
      if (
        !binding.approved ||
        !(binding.scope === surface || surfaceRoutes.has(boundRoute)) ||
        (route !== undefined && route !== boundRoute)
      ) {
        return [];
      }
      return Object.entries(binding.viewports)
        .sort(([left], [right]) => Number(right) - Number(left))
        .flatMap(([, frames]) =>
          frames.flatMap(frame => {
            const file = join(root, frame.still);
            if (!existsSync(file)) return [];
            if (sha256(readFileSync(file)) !== frame.sha256) {
              throw new Error(`approved-screen-hash-mismatch: ${frame.still}`);
            }
            return [
              {
                route: boundRoute,
                path: frame.still,
                sha256: frame.sha256,
                nodeId: frame.nodeId,
                penFile: frame.penFile,
              },
            ];
          })
        );
    });
  if (screens.length === 0) {
    throw new Error(
      `no-approved-screens: ${surface}${route ? ` (${route})` : ''}`
    );
  }

  const tokenPath = 'design.tokens.json';
  const manifest = manifestSchema.parse({
    schema: 'jovie.design-ref-pack/v1',
    surface,
    screens,
    tokens: {
      path: tokenPath,
      sha256: sha256(readFileSync(join(root, tokenPath))),
    },
    direction: context.direction,
    references: context.references.map(({ record: { reference } }) => ({
      id: reference.id,
      title: reference.source.title,
      url: reference.source.url ?? undefined,
    })),
  });
  return { packId: sha256(JSON.stringify(manifest)), ...manifest };
}

export function runRefPack(
  args: string[],
  root: string,
  outputDir = join(root, '.cache/ref-packs')
): string {
  const { values } = parseArgs({
    args,
    options: {
      surface: { type: 'string' },
      route: { type: 'string' },
      json: { type: 'boolean' },
      prompt: { type: 'boolean' },
    },
  });
  const surface = values.surface?.trim().toLowerCase();
  if (!surface || (values.json && values.prompt)) {
    throw new Error(
      'usage: design:ref-pack --surface <surface> [--route <path>] [--json | --prompt]'
    );
  }
  const pack = buildRefPack(root, surface, values.route);
  const output = join(outputDir, `${pack.packId}.json`);
  const json = JSON.stringify(pack, null, 2);
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(output, `${json}\n`);

  if (values.prompt) {
    return [
      `Design reference pack ${pack.packId}`,
      ...pack.screens.slice(0, 5).map(screen => `- Review ${screen.path}`),
      ...pack.direction.tokenMap.map(
        rule => `- ${rule.principle} → ${rule.jovie}`
      ),
      ...pack.direction.antiGoals.map(goal => `- Avoid ${goal}`),
    ].join('\n');
  }
  return values.json ? json : relative(root, output);
}

if (process.argv[1] === join(import.meta.dirname, 'design-ref-pack.ts')) {
  try {
    console.log(
      runRefPack(process.argv.slice(2), join(import.meta.dirname, '../../..'))
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
