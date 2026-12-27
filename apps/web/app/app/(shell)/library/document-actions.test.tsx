import { describe, expect, it, vi } from 'vitest';
import {
  convertContextMenuItems,
  convertToCommonDropdownItems,
} from '@/components/organisms/table/molecules/TableContextMenu';
import { track } from '@/lib/analytics';
import { document } from './creator-document-test-fixture';
import { buildDocumentActions } from './document-actions';

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
describe('document actions', () => {
  it.each(['idea', 'script', 'research'] as const)(
    'shares the exact %s list across row, overflow and sidebar',
    kind => {
      const ops = {
        develop: vi.fn(),
        task: vi.fn(),
        attach: vi.fn(),
        change: vi.fn(),
        requestDelete: vi.fn(),
      };
      for (const surface of ['row', 'sidebar', 'overflow'] as const) {
        const menu = buildDocumentActions(
          { ...document, kind, canDelete: true },
          ops,
          surface
        );
        const labels = [
          'Develop With Jovie',
          'Turn Into Task…',
          'Attach To Release…',
          'Copy Text',
          'Change Type',
          '—',
          'Delete…',
        ];
        expect(menu.map(i => ('label' in i ? i.label : '—'))).toEqual(labels);
        expect(convertContextMenuItems(menu).map(i => i.label || '—')).toEqual(
          labels
        );
        expect(
          convertToCommonDropdownItems(menu).map(i =>
            'label' in i ? i.label : '—'
          )
        ).toEqual(labels);
        for (const item of menu)
          if ('onClick' in item && item.id !== 'copy-text') item.onClick();
        expect(track).toHaveBeenLastCalledWith('work_menu_action', {
          action_id: 'delete',
          kind,
          surface,
        });
      }
      expect(ops.requestDelete).toHaveBeenCalledTimes(3);
      expect(ops.develop).toHaveBeenCalledTimes(3);
      expect(ops.task).toHaveBeenCalledTimes(3);
      expect(ops.attach).toHaveBeenCalledTimes(3);
      for (const doc of [
        { ...document, canDelete: true, isVoiceAndBrand: true as const },
        { ...document, canDelete: false },
      ]) {
        expect(
          buildDocumentActions(doc, ops, 'row').some(
            i => 'id' in i && i.id === 'delete'
          )
        ).toBe(false);
      }
    }
  );
});
