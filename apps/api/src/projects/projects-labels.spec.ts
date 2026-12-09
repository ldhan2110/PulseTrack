import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ProjectsService } from './projects.service';
import {
  LABELS_INCLUDE,
  resolveProjectLabels,
} from '../labels/label-assign.util';

function setup(existing: { id: string; name: string }[]) {
  const tx = {
    projectLabel: {
      updateMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
  };
  const prisma = {
    projectLabel: {
      findMany: vi.fn().mockResolvedValueOnce(existing).mockResolvedValue([]),
    },
    $transaction: vi.fn(async (cb: any) => cb(tx)),
  };
  const service = new ProjectsService(prisma as any, {} as any);
  return { service, prisma, tx };
}

describe('ProjectsService.setLabels', () => {
  it('rejects empty names, bad colors and duplicate names (case-insensitive)', async () => {
    const { service } = setup([]);
    await expect(
      service.setLabels('p1', [
        { name: ' ', color: '#ffffff', isActive: true },
      ]),
    ).rejects.toThrow(/empty/);
    await expect(
      service.setLabels('p1', [{ name: 'A', color: 'red', isActive: true }]),
    ).rejects.toThrow(/hex color/);
    await expect(
      service.setLabels('p1', [
        { name: 'Bug', color: '#ffffff', isActive: true },
        { name: 'bug', color: '#000000', isActive: false },
      ]),
    ).rejects.toThrow(/Duplicate/);
  });

  it('rejects names longer than 20 characters (after trimming)', async () => {
    const { service } = setup([]);
    await expect(
      service.setLabels('p1', [{ name: 'x'.repeat(21), color: '#ffffff', isActive: true }]),
    ).rejects.toThrow(/20 characters/);
    await expect(
      service.setLabels('p1', [{ name: ` ${'x'.repeat(20)} `, color: '#ffffff', isActive: true }]),
    ).resolves.toBeDefined();
  });

  it('rejects ids from another project', async () => {
    const { service } = setup([{ id: 'l1', name: 'A' }]);
    await expect(
      service.setLabels('p1', [
        { id: 'foreign', name: 'X', color: '#ffffff', isActive: true },
      ]),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('deactivates omitted labels, updates kept ones, creates new ones in order', async () => {
    const { service, tx } = setup([
      { id: 'l1', name: 'Keep' },
      { id: 'l2', name: 'Drop' },
    ]);
    await service.setLabels(
      'p1',
      [
        { name: 'New', color: '#00FF00', isActive: true },
        { id: 'l1', name: ' Keep ', color: '#ff0000', isActive: true },
      ],
      'u1',
    );
    expect(tx.projectLabel.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['l2'] } },
      data: { isActive: false, updatedBy: 'u1' },
    });
    expect(tx.projectLabel.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        name: 'New',
        color: '#00ff00',
        position: 0,
        projectId: 'p1',
      }),
    });
    expect(tx.projectLabel.update).toHaveBeenLastCalledWith({
      where: { id: 'l1' },
      data: expect.objectContaining({
        name: 'Keep',
        color: '#ff0000',
        position: 1,
      }),
    });
  });

  it('reuses an omitted row when a new label has its name', async () => {
    const { service, tx } = setup([{ id: 'l2', name: 'Old' }]);
    await service.setLabels('p1', [
      { name: 'old', color: '#123456', isActive: true },
    ]);
    expect(tx.projectLabel.create).not.toHaveBeenCalled();
    expect(tx.projectLabel.updateMany).not.toHaveBeenCalled();
    expect(tx.projectLabel.update).toHaveBeenLastCalledWith({
      where: { id: 'l2' },
      data: expect.objectContaining({ name: 'old', isActive: true }),
    });
  });

  it('allows an empty list', async () => {
    const { service } = setup([]);
    await expect(service.setLabels('p1', [])).resolves.toEqual([]);
  });
});

describe('resolveProjectLabels', () => {
  const db = (rows: any[]) => ({
    projectLabel: { findMany: vi.fn().mockResolvedValue(rows) },
  });

  it('rejects ids that are not in the project', async () => {
    await expect(resolveProjectLabels(db([]), 'p1', ['x'])).rejects.toThrow(
      /do not belong/,
    );
  });

  it('rejects applying an inactive label', async () => {
    const rows = [{ id: 'l1', name: 'Old', isActive: false, position: 0 }];
    await expect(resolveProjectLabels(db(rows), 'p1', ['l1'])).rejects.toThrow(
      /inactive/,
    );
  });

  it('de-duplicates ids and returns [] for none', async () => {
    const d = db([{ id: 'l1', name: 'A', isActive: true, position: 0 }]);
    await expect(
      resolveProjectLabels(d, 'p1', ['l1', 'l1']),
    ).resolves.toHaveLength(1);
    await expect(resolveProjectLabels(d, 'p1', [])).resolves.toEqual([]);
  });
});

describe('LABELS_INCLUDE', () => {
  it('only returns active labels on tickets', () => {
    expect(LABELS_INCLUDE.where).toEqual({ label: { isActive: true } });
  });
});

describe('ProjectsService.deleteLabel', () => {
  const make = (found: { id: string; isActive: boolean } | null) => {
    const prisma = {
      projectLabel: {
        findFirst: vi.fn().mockResolvedValue(found),
        delete: vi.fn().mockResolvedValue({}),
      },
    };
    return { prisma, service: new ProjectsService(prisma as any, {} as any) };
  };

  it('deletes an inactive label of the project', async () => {
    const { prisma, service } = make({ id: 'l1', isActive: false });
    await expect(service.deleteLabel('p1', 'l1')).resolves.toEqual({ deleted: true });
    expect(prisma.projectLabel.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'l1', projectId: 'p1' } }),
    );
    expect(prisma.projectLabel.delete).toHaveBeenCalledWith({ where: { id: 'l1' } });
  });

  it('refuses an active label', async () => {
    const { prisma, service } = make({ id: 'l1', isActive: true });
    await expect(service.deleteLabel('p1', 'l1')).rejects.toThrow(/deactivate/);
    expect(prisma.projectLabel.delete).not.toHaveBeenCalled();
  });

  it('404s for a label of another project', async () => {
    const { prisma, service } = make(null);
    await expect(service.deleteLabel('p1', 'other')).rejects.toThrow(/not found/i);
    expect(prisma.projectLabel.delete).not.toHaveBeenCalled();
  });
});
