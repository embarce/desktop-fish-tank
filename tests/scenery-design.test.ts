import { describe, expect, it } from 'vitest';
import { Pond } from '../src/app/domain/pond';
import {
  MAX_SCENERY_PROPS, activeScenery, addSceneryProp, createSceneryDesign, defaultSceneryWorkspace,
  importSceneryPackage, normalizeSceneryWorkspace, saveSceneryAsVersion, sceneryPackage,
  sceneryConch, sceneryPillars, updateSceneryDesign, validateSceneryDesign,
} from '../src/app/domain/scenery-design';

const DAY = new Date('2026-12-25T10:00:00Z');

describe('scenery schemes', () => {
  it('starts with a classic applied scheme and useful editable presets', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    expect(workspace.designs).toHaveLength(5);
    expect(activeScenery(workspace).id).toBe('scenery-classic');
    expect(workspace.designs.find(item => item.id === 'scenery-kelp')?.props.length).toBeGreaterThanOrEqual(4);
    expect(activeScenery(workspace).objects.map(item => item.kind)).toEqual(['shipwreck', 'conch', 'pillar-west']);
    expect(sceneryPillars(activeScenery(workspace))).toHaveLength(1);
    expect(workspace.designs.find(item => item.id === 'scenery-wreck')?.objects.find(item => item.kind === 'shipwreck')?.enabled).toBe(true);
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
    for (let i = 0; i < MAX_SCENERY_PROPS + 4; i++) { const result = addSceneryProp(design, i % 2 ? 'shell' : 'starfish'); design = result.design; }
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
    expect(normalizeSceneryWorkspace({ formatVersion: 1, designs: [] }).designs).toHaveLength(5);
  });

  it('moves and cancels functional objects without taking down ecological spots', () => {
    const workspace = defaultSceneryWorkspace(DAY);
    const design = workspace.designs[0]!;
    expect(sceneryConch(design)?.x).toBe(276);
    expect(sceneryPillars(design).map(item => item.x)).toEqual([206]);
    const moved = { ...design, objects: design.objects.map(item => item.kind === 'conch' ? { ...item, enabled: false } : item.kind === 'pillar-west' ? { ...item, x: 112 } : item) };
    expect(sceneryConch(moved)).toBeUndefined();
    expect(sceneryPillars(moved).find(item => item.id === 'pillar-west')?.x).toBe(112);

    const pond = new Pond({ mode: 'single', species: ['dragon'] }, true); pond.reset();
    pond.setPillars([]);
    expect(pond.tap(206, 150).kind).toBe('water');
    expect(pond.tap(206, 242).kind).toBe('water');
    pond.setPillars(sceneryPillars({ ...moved, objects: moved.objects.map(item => item.kind === 'pillar-west' ? { ...item, enabled: true } : item) }));
    expect(pond.tap(112, 242)).toMatchObject({ kind: 'pillar', action: 'summoned' });
  });

  it('upgrades the original saved conch position to the new sand location', () => {
    const oldWorkspace = defaultSceneryWorkspace(DAY);
    oldWorkspace.designs[0]!.objects = oldWorkspace.designs[0]!.objects.map(item => item.kind === 'conch' ? { ...item, x: 94, y: 204 } : item);
    const normalized = normalizeSceneryWorkspace(oldWorkspace);
    expect(sceneryConch(normalized.designs[0]!)?.x).toBe(276);
    expect(sceneryConch(normalized.designs[0]!)?.y).toBe(246);
  });
});
