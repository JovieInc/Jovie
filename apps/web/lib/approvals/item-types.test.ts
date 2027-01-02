import { describe, expect, it } from 'vitest';
import { APPROVAL_SOURCES } from './contract';
import {
  APPROVAL_ITEM_TYPES,
  approvalItemType,
  defaultApprovalItemType,
  isApprovalActionAllowed,
} from './item-types';

describe('approval item type registry', () => {
  it.each(APPROVAL_ITEM_TYPES)('$id declares what Yes changes', type => {
    expect(type.effect?.trim()).toBeTruthy();
    expect(type.effect.trim()).not.toMatch(/^(none|nothing|no effect|n\/a)$/i);
  });

  it('registers unique ids prefixed with their product', () => {
    const ids = APPROVAL_ITEM_TYPES.map(type => type.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const type of APPROVAL_ITEM_TYPES) {
      expect(type.id.startsWith(`${type.workspace}.`)).toBe(true);
    }
  });

  it('gives every source a default type in exactly one product', () => {
    for (const source of APPROVAL_SOURCES) {
      const homes = (['ov', 'customer'] as const).filter(
        workspace => defaultApprovalItemType(workspace, source) !== null
      );
      expect(homes).toHaveLength(1);
    }
  });

  it('resolves the Ovie slice-1 sources', () => {
    expect(defaultApprovalItemType('ov', 'summer')?.id).toBe('ov.summer.card');
    expect(defaultApprovalItemType('ov', 'linear')?.id).toBe(
      'ov.linear.needs-tim'
    );
  });

  it('never resolves a type across products or sources', () => {
    expect(approvalItemType('ov.summer.card', 'customer', 'summer')).toBeNull();
    expect(approvalItemType('ov.summer.card', 'ov', 'linear')).toBeNull();
    expect(approvalItemType('ov.unknown', 'ov', 'summer')).toBeNull();
  });

  it('allows accept and decline, and no cancel until a source can take it', () => {
    const type = approvalItemType('ov.summer.card', 'ov', 'summer');
    expect(isApprovalActionAllowed(type, 'accept')).toBe(true);
    expect(isApprovalActionAllowed(type, 'decline')).toBe(true);
    expect(isApprovalActionAllowed(type, 'cancel')).toBe(false);
    expect(isApprovalActionAllowed(null, 'accept')).toBe(false);
  });
});
