import { BadRequestException } from '@nestjs/common';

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

/** Include fragment for Task/Bug queries: labels in project order. */
export const LABELS_INCLUDE = {
  include: { label: true },
  orderBy: { label: { position: 'asc' } },
} as const;

/**
 * Validates that every id is a label of this project and returns them in project order.
 * Inactive labels are only accepted when already attached to the ticket (`keepIds`),
 * so a deactivated label stays on old tickets but cannot be newly applied.
 */
export async function resolveProjectLabels(
  db: LabelDb,
  projectId: string,
  labelIds: string[],
  keepIds: string[] = [],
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
  const keep = new Set(keepIds);
  if (rows.some((r) => !r.isActive && !keep.has(r.id))) {
    throw new BadRequestException('Cannot apply an inactive label');
  }
  return rows;
}

export function labelNames(rows: { name: string }[]): string {
  return rows.map((r) => r.name).join(', ');
}
