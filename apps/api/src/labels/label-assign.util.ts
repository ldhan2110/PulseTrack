import { BadRequestException } from '@nestjs/common';

/** Max label name length (after trimming). Keep in sync with apps/web/src/lib/labels.ts. */
export const LABEL_NAME_MAX = 20;

/** Minimal Prisma surface needed here — works with the client or an interactive tx. */
type LabelDb = {
  projectLabel: {
    findMany(
      args: any,
    ): Promise<
      { id: string; name: string; isActive: boolean; position: number }[]
    >;
  };
};

/**
 * Include fragment for Task/Bug queries: active labels only, in project order.
 * Links to inactive labels stay in the DB (so reactivating restores them) but are never returned.
 */
export const LABELS_INCLUDE = {
  where: { label: { isActive: true } },
  include: { label: true },
  orderBy: { label: { position: 'asc' } },
} as const;

/**
 * Validates that every id is a label of this project and returns them in project order.
 * Inactive labels are rejected: they are hidden from tickets and cannot be applied.
 */
export async function resolveProjectLabels(
  db: LabelDb,
  projectId: string,
  labelIds: string[],
) {
  const ids = [...new Set(labelIds)];
  if (ids.length === 0) return [];
  const rows = await db.projectLabel.findMany({
    where: { projectId, id: { in: ids } },
    orderBy: { position: 'asc' },
  });
  if (rows.length !== ids.length) {
    throw new BadRequestException(
      'One or more labels do not belong to this project',
    );
  }
  if (rows.some((r) => !r.isActive)) {
    throw new BadRequestException('Cannot apply an inactive label');
  }
  return rows;
}

export function labelNames(rows: { name: string }[]): string {
  return rows.map((r) => r.name).join(', ');
}
