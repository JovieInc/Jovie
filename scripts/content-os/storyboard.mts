import {
  linkSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { digest, type Project } from './project.mts';

export function planStoryboard(
  project: Project,
  setup: { setRef: string; outfitRef: string }
) {
  const canon = project.canon as {
    character?: { id?: string; wardrobe?: { collectionRef?: string } };
  } | null;
  const characterRef = canon?.character?.id;
  const wardrobeRef = canon?.character?.wardrobe?.collectionRef;
  if (
    characterRef !== 'character:tim-white' ||
    wardrobeRef !== 'character:tim-white/wardrobe'
  ) {
    throw new Error(
      'The approved revision must reference the Tim White canon.'
    );
  }
  if (!/^set:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(setup.setRef)) {
    throw new Error('Provide a set reference from the approved Blender sets.');
  }
  if (
    !/^character:tim-white\/wardrobe\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(
      setup.outfitRef
    )
  ) {
    throw new Error('Provide an outfit reference from the Tim White wardrobe.');
  }

  const scriptDigest = digest(project);
  const aspectRatio = '2.40:1' as const;
  const schema = 'jovie-content-storyboard/v1' as const;
  const boardId = digest([schema, scriptDigest, setup.setRef, setup.outfitRef]);
  return {
    schema,
    id: boardId,
    script: { revision: project.revision, digest: scriptDigest },
    title: project.draft.title,
    aspectRatio,
    shots: project.draft.spoken.map(block => ({
      blockId: block.id,
      line: block.text,
      scale: 'medium' as const,
      characterRef,
      setRef: setup.setRef,
      outfitRef: setup.outfitRef,
      frameRequest: {
        idempotencyKey: digest([boardId, block.id]),
        aspectRatio,
      },
    })),
  };
}

export function writeStoryboard(
  directory: string,
  board: ReturnType<typeof planStoryboard>
): string {
  const path = join(directory, `storyboard-${board.id}.json`);
  const payload = `${JSON.stringify(board, null, 2)}\n`;
  const temporary = mkdtempSync(join(directory, '.storyboard-'));
  try {
    const source = join(temporary, 'board.json');
    writeFileSync(source, payload, { mode: 0o600, flush: true });
    try {
      linkSync(source, path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (readFileSync(path, 'utf8') !== payload) {
        throw new Error('The existing storyboard does not match this request.');
      }
    }
    return path;
  } finally {
    rmSync(temporary, { recursive: true });
  }
}
