import { Schema } from '@tiptap/pm/model';
import { Mapping, StepMap, Transform } from '@tiptap/pm/transform';
import { describe, expect, it } from 'vitest';
import {
  createDocumentCommentAnchor,
  mapDocumentCommentAnchor,
} from './comment-anchor';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'text*' },
    text: {},
  },
});

const doc = schema.node('doc', null, [
  schema.node('paragraph', null, schema.text('Say hello today')),
  schema.node('paragraph', null, schema.text('Say hello again')),
]);

const anchor = { quote: 'hello', range: { from: 5, to: 10 } };

describe('Library document comment anchors', () => {
  it('captures the exact selection even when the same quote appears twice', () => {
    expect(createDocumentCommentAnchor(doc, 5, 10)).toEqual(anchor);
    expect(createDocumentCommentAnchor(doc, 22, 27)).toEqual({
      quote: 'hello',
      range: { from: 22, to: 27 },
    });
  });

  it('rejects empty, whitespace-only, and out-of-bounds selections', () => {
    expect(createDocumentCommentAnchor(doc, 5, 5)).toBeNull();
    expect(createDocumentCommentAnchor(doc, 4, 5)).toBeNull();
    expect(
      createDocumentCommentAnchor(doc, 5, doc.content.size + 1)
    ).toBeNull();
  });

  it('moves with edits around the selection and excludes edge insertions', () => {
    const edit = new Transform(doc)
      .insert(1, schema.text('Please '))
      .insert(12, schema.text('really '))
      .insert(24, schema.text(' right now'));

    const mapped = mapDocumentCommentAnchor(anchor, edit);
    expect(mapped.range).toEqual({ from: 19, to: 24 });
    expect(edit.doc.textBetween(19, 24)).toBe('hello');
  });

  it('keeps a partially deleted selection attached to surviving text', () => {
    const edit = new Transform(doc).delete(4, 7);
    const mapped = mapDocumentCommentAnchor(anchor, edit);

    expect(mapped).toEqual({ quote: 'hello', range: { from: 4, to: 7 } });
    expect(edit.doc.textBetween(4, 7)).toBe('llo');
  });

  it('preserves the quote when the entire selection disappears across steps', () => {
    const edit = new Transform(doc).delete(5, 7).delete(5, 8);
    const orphan = mapDocumentCommentAnchor(anchor, edit);

    expect(orphan).toEqual({ quote: 'hello', range: null });
    expect(
      mapDocumentCommentAnchor(
        orphan,
        new Transform(edit.doc).insert(5, schema.text('hello'))
      )
    ).toBe(orphan);
  });

  it('orphans a fully replaced selection even with equal-length text', () => {
    const edit = new Transform(doc).replaceWith(5, 10, schema.text('world'));

    expect(mapDocumentCommentAnchor(anchor, edit)).toEqual({
      quote: 'hello',
      range: null,
    });
  });

  it('orphans a range when only its enclosing paragraph remains', () => {
    const document = schema.node('doc', null, [
      schema.node('paragraph', null, schema.text('hello')),
    ]);
    const wholeDocument = createDocumentCommentAnchor(
      document,
      0,
      document.content.size
    );
    expect(wholeDocument).not.toBeNull();
    if (!wholeDocument) throw new Error('Expected a document anchor');

    expect(
      mapDocumentCommentAnchor(
        wholeDocument,
        new Transform(document).delete(1, 6)
      )
    ).toEqual({ quote: 'hello', range: null });
  });

  it('uses only the selected span of a transaction mapping', () => {
    const mapping = new Mapping([new StepMap([1, 0, 2]), StepMap.empty]);

    expect(
      mapDocumentCommentAnchor(anchor, { doc, mapping: mapping.slice(1) })
    ).toBe(anchor);
  });
});
