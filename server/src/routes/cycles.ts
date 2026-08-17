import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import { asyncRoute, HttpError, validateBody, type Schema } from '../middleware.js';

export const cyclesRouter = Router();

const CYCLE_STATUSES = ['active', 'upcoming', 'completed'] as const;

const CYCLE_FIELDS: Schema = {
  name: { type: 'string', nonEmpty: true },
  description: { type: 'string' },
  startDate: { type: 'string' },
  endDate: { type: 'string' },
  status: { type: 'string', oneOf: CYCLE_STATUSES }
};

// GET all cycles
cyclesRouter.get('/', asyncRoute(async (_req: Request, res: Response) => {
  const cycles = await prisma.cycle.findMany({
    orderBy: { createdAt: 'asc' },
    include: { issues: { select: { id: true, state: true, storyPoints: true } } }
  });
  res.json({ success: true, data: cycles });
}));

// POST cycle
cyclesRouter.post('/', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, {
    ...CYCLE_FIELDS,
    name: { type: 'string', required: true, nonEmpty: true }
  });

  const cycle = await prisma.cycle.create({
    data: {
      name: (body.name as string).trim(),
      description: (body.description as string) || '',
      startDate: (body.startDate as string) || new Date().toISOString().split('T')[0]!,
      endDate: (body.endDate as string) || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]!,
      status: (body.status as string) || 'active'
    }
  });
  res.status(201).json({ success: true, data: cycle });
}));

// PATCH cycle
cyclesRouter.patch('/:id', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, CYCLE_FIELDS);
  if (Object.keys(body).length === 0) throw new HttpError(400, 'No updatable fields supplied.');

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) data.name = (body.name as string).trim();
  if (body.description !== undefined) data.description = body.description;
  if (body.startDate !== undefined) data.startDate = body.startDate;
  if (body.endDate !== undefined) data.endDate = body.endDate;
  if (body.status !== undefined) data.status = body.status;

  const cycle = await prisma.cycle.update({ where: { id: req.params.id as string }, data });
  res.json({ success: true, data: cycle });
}));

/**
 * DELETE cycle. Cascades to issues in the schema, so refuse while any still
 * reference it unless the caller supplies ?reassignTo=<cycleId>.
 */
cyclesRouter.delete('/:id', asyncRoute(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const reassignTo = typeof req.query.reassignTo === 'string' ? req.query.reassignTo : null;

  const issueCount = await prisma.issue.count({ where: { cycleId: id } });

  if (issueCount > 0) {
    if (!reassignTo) {
      throw new HttpError(
        409,
        `Cycle still has ${issueCount} issue(s). Move them first, or call again with ?reassignTo=<cycleId>.`
      );
    }
    if (reassignTo === id) throw new HttpError(400, 'reassignTo must be a different cycle.');

    const target = await prisma.cycle.findUnique({ where: { id: reassignTo } });
    if (!target) throw new HttpError(400, `Target cycle ${reassignTo} does not exist.`);

    await prisma.$transaction([
      prisma.issue.updateMany({ where: { cycleId: id }, data: { cycleId: reassignTo } }),
      prisma.cycle.delete({ where: { id } })
    ]);

    return res.json({
      success: true,
      message: `Cycle ${id} deleted; ${issueCount} issue(s) reassigned to ${reassignTo}.`
    });
  }

  await prisma.cycle.delete({ where: { id } });
  res.json({ success: true, message: `Cycle ${id} deleted.` });
}));
