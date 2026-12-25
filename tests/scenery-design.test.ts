import { describe, expect, it } from 'vitest';
import {
  MAX_SCENERY_PROPS, activeScenery, addSceneryProp, createSceneryDesign, defaultSceneryWorkspace,
  importSceneryPackage, normalizeSceneryWorkspace, saveSceneryAsVersion, sceneryPackage,
  updateSceneryDesign, validateSceneryDesign,
} from '../src/app/domain/scenery-design';

const DAY = new Date('2026-12-25T10:00:00Z');

describe('scenery schemes', () => {
  it('starts with a classic applied scheme and useful editable presets', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    expect(workspace.designs).toHaveLength(4);
    expect(activeScenery(workspace).id).toBe('scenery-classic');
    expect(workspace.designs.find(item => item.id === 'scenery-kelp')?.props.length).toBeGreaterThanOrEqual(4);
  });

  it('creates, copies and versions schemes without changing the applied scheme until explicitly saved', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    const created = createSceneryDesign(workspace, null, '新礁景', DAY);
    expect(created.design.props).toEqual([]);
    expect(created.workspace.revision).toBe(workspace.revision);
    const updated = updateSceneryDesign(created.workspace, { ...created.design, description: '改过说明' }, DAY);
    expect(updated.designs.find(item => item.id === created.design.id)?.description).toBe('改过说明');
    const versioned = saveSceneryAsVersion(updated, updated.designs.find(item => item.id === created.design.id)!, DAY);
    expect(versioned.designs.find(item => item.id === created.design.id)?.version).toBe(2);
  });

  it('keeps props inside the safe placement area and enforces the prop cap', () => {
    let design = defaultSceneryWorkspace(DAY).designs[0]!;
    for (let i = 0; i < MAX_SCENERY_PROPS + 4; i++) { const result = addSceneryProp(design, i % 2 ? 'shell' : 'lantern'); design = result.design; }
    expect(design.props).toHaveLength(MAX_SCENERY_PROPS);
    expect(design.props.every(item => item.x >= 10 && item.x <= 310 && item.y >= 78 && item.y <= 262)).toBe(true);
    expect(validateSceneryDesign(design)).toEqual([]);
  });

  it('roundtrips a scenery package through local import validation', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    const design = workspace.designs.find(item => item.id === 'scenery-dusk')!;
    const imported = importSceneryPackage({ ...workspace, designs: [workspace.designs[0]!] }, JSON.parse(sceneryPackage(design)), DAY);
    expect(imported.errors).toEqual([]);
    expect(imported.design?.name).toBe('暮色珊瑚');
    expect(imported.design?.props.length).toBe(design.props.length);
    expect(imported.workspace.designs.some(item => item.id === imported.design?.id)).toBe(true);
    expect(importSceneryPackage(workspace, { format: 'wrong', design }).errors[0]).toContain('格式或版本不受支持');
  });

  it('rejects unsupported prop kinds and normalizes legacy or malformed workspaces safely', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    const design = workspace.designs[0]!;
    const bad = { ...design, props: [{ id: 'x', kind: 'script', x: 10, y: 80, layer: 'front', scale: 1, flip: false }] };
    expect(validateSceneryDesign(bad as typeof design).join('；')).toContain('不支持的装饰类型');
    expect(normalizeSceneryWorkspace({ formatVersion: 1, designs: [] }).designs).toHaveLength(4);
  });
});
