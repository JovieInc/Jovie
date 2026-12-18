import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  ArtDirectionSchema,
  buildDesignRefContext,
} from '@/lib/agent-os/design-reference-corpus/refs-context';
import { interactionReferences } from '../../../docs/design-system/motion-effects.json';
import { loadBindings } from '../../../scripts/design/pen-bindings-lib.mjs';
import { readScreens } from '../../../scripts/lib/component-cert-screens.mjs';
import { findMotionOpportunities, motionPrompt } from './design-motion';
import { bindingPages, readSurfaceSources } from './design-ref-pack-sources';
import { designRefsDir, loadCorpus, loadDirections } from './design-refs-store';

const sha256 = (data: string | Buffer) =>
  createHash('sha256').update(data).digest('hex');

const frameSchema = z.object({
  still: z.string(),
  figmaFrameId: z.string().optional(),
  nodeId: z.string(),
  penFile: z.string(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});

const bindingsSchema = z.object({
  routes: z.record(
    z.string(),
    z.object({
      scope: z.string(),
      sources: z.array(z.string()),
      approved: z.object({ by: z.string() }).optional(),
      viewports: z.record(z.string(), z.array(frameSchema)).default({}),
    })
  ),
});

const certScreensSchema = z.object({
  screens: z.record(
    z.string(),
    z.object({ route: z.string(), page: z.string() })
  ),
});

const certStillsSchema = z.object({
  penFile: z.object({ name: z.string() }),
  frames: z.array(
    z.object({
      sectionId: z.string(),
      status: z.string(),
      stillPath: z.string(),
      penFile: z.string().optional(),
      fileHash: z.string().nullish(),
      penNodeId: z.string(),
    })
  ),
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
        figmaFrameId: z.string().optional(),
        certScreen: z.string().optional(),
      })
    )
    .min(1),
  tokens: z.object({
    path: z.string(),
    sha256: z.string(),
    names: z.array(z.string()),
  }),
  components: z.array(
    z.object({
      id: z.string(),
      owner: z.string(),
      publicImport: z.string(),
      exports: z.array(z.string()),
    })
  ),
  gaps: z.array(z.string()),
  direction: ArtDirectionSchema,
  references: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      url: z.string().optional(),
    })
  ),
});

export function buildRefPack(
  root: string,
  surface: string,
  route?: string,
  states: unknown = []
) {
  const refs = designRefsDir(root);
  const context = buildDesignRefContext(
    loadCorpus(refs),
    loadDirections(refs),
    {
      surface,
    }
  );
  if (!context.direction) {
    throw new Error(
      `no-active-direction: ${surface} (gap: active art direction)`
    );
  }

  const bindings = bindingsSchema.parse(loadBindings(root));
  const cert = certScreensSchema.parse(readScreens(root));
  const surfaceRoutes = new Set(
    Object.entries(cert.screens)
      .filter(([name]) => name.split('/').includes(surface))
      .map(([, screen]) => screen.route)
  );
  const matchesRoute = (candidate: string) =>
    route === undefined || route === candidate;
  const selectedBindings = Object.entries(bindings.routes)
    .filter(
      ([boundRoute, binding]) =>
        matchesRoute(boundRoute) &&
        (binding.scope === surface || surfaceRoutes.has(boundRoute))
    )
    .sort(([left], [right]) => left.localeCompare(right, 'en'));
  const selectedRoutes = new Set([
    ...[...surfaceRoutes].filter(matchesRoute),
    ...selectedBindings.map(([boundRoute]) => boundRoute),
  ]);
  const certEntries = Object.entries(cert.screens).filter(([, screen]) =>
    selectedRoutes.has(screen.route)
  );
  const certRoutes = new Map(
    certEntries.map(([id, screen]) => [id, screen.route])
  );
  const gaps: string[] = [];
  const screens: z.infer<typeof manifestSchema>['screens'] =
    selectedBindings.flatMap(([boundRoute, binding]) => {
      if (!binding.approved) return [];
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
                figmaFrameId: frame.figmaFrameId,
              },
            ];
          })
        );
    });
  const certStills = certStillsSchema.parse(
    JSON.parse(
      readFileSync(
        join(root, 'docs/pen-stills/golden-path/manifest.json'),
        'utf8'
      )
    )
  );
  // Cert stills are exported on demand. A manifest entry alone is no image.
  for (const frame of certStills.frames) {
    const certRoute = certRoutes.get(frame.sectionId);
    if (
      !certRoute ||
      frame.status !== 'active' ||
      frame.penNodeId.startsWith('pending')
    )
      continue;
    const file = join(root, frame.stillPath);
    if (!existsSync(file)) {
      gaps.push('cert-still-unavailable: ' + frame.stillPath);
      continue;
    }
    const hash = sha256(readFileSync(file));
    if (frame.fileHash && frame.fileHash.replace(/^sha256:/, '') !== hash) {
      throw new Error('cert-screen-hash-mismatch: ' + frame.stillPath);
    }
    screens.push({
      route: certRoute,
      path: frame.stillPath,
      sha256: hash,
      nodeId: frame.penNodeId,
      penFile: frame.penFile ?? certStills.penFile.name,
      certScreen: frame.sectionId,
    });
  }
  if (screens.length === 0) {
    throw new Error(
      `no-approved-screens: ${surface}${route ? ` (${route})` : ''}`
    );
  }

  const tokenPath = 'design.tokens.json';
  const tokens = readFileSync(join(root, tokenPath));
  const pages = certEntries.map(([, screen]) => screen.page);
  const certRouteSet = new Set(certRoutes.values());
  for (const [boundRoute, binding] of selectedBindings) {
    if (!certRouteSet.has(boundRoute)) {
      pages.push(...bindingPages(root, boundRoute, binding.sources));
    }
  }
  const { components, tokenNames } = readSurfaceSources(root, pages, tokens);
  const manifest = manifestSchema.parse({
    schema: 'jovie.design-ref-pack/v1',
    surface,
    screens,
    tokens: {
      path: tokenPath,
      sha256: sha256(tokens),
      names: tokenNames,
    },
    components,
    gaps: gaps.sort(),
    direction: context.direction,
    references: context.references.map(({ record: { reference } }) => ({
      id: reference.id,
      title: reference.source.title,
      url: reference.source.url ?? undefined,
    })),
  });
  const pack = {
    ...manifest,
    motion: {
      references: interactionReferences,
      proposals: findMotionOpportunities(states),
    },
  };
  return { packId: sha256(JSON.stringify(pack)), ...pack };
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
      states: { type: 'string' },
      json: { type: 'boolean' },
      prompt: { type: 'boolean' },
    },
  });
  const surface = values.surface?.trim().toLowerCase();
  if (!surface || (values.json && values.prompt)) {
    throw new Error(
      'usage: design:ref-pack --surface <surface> [--route <path>] [--states <file>] [--json | --prompt]'
    );
  }
  const states = values.states
    ? JSON.parse(readFileSync(resolve(root, values.states), 'utf8'))
    : [];
  const pack = buildRefPack(root, surface, values.route, states);
  const output = join(outputDir, `${pack.packId}.json`);
  const json = JSON.stringify(pack, null, 2);
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(output, `${json}\n`);

  if (values.prompt) {
    return [
      `Design reference pack ${pack.packId}`,
      ...[
        ...pack.screens.filter(screen => screen.certScreen),
        ...pack.screens.filter(screen => !screen.certScreen),
      ]
        .slice(0, 5)
        .map(screen => `- Review ${screen.path}`),
      ...pack.direction.tokenMap.map(
        rule => `- ${rule.principle} → ${rule.jovie}`
      ),
      ...pack.direction.antiGoals.map(goal => `- Avoid ${goal}`),
      ...motionPrompt(pack.motion.proposals),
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
