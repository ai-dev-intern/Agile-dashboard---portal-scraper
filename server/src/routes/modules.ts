import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import { asyncRoute, HttpError, validateBody, type Schema } from '../middleware.js';

export const modulesRouter = Router();

const MODULE_FIELDS: Schema = {
  name: { type: 'string', nonEmpty: true },
  layer: { type: 'string' },
  description: { type: 'string' },
  leadId: { type: 'string' }
};

// GET all modules
modulesRouter.get('/', asyncRoute(async (_req: Request, res: Response) => {
  const modules = await prisma.module.findMany({
    orderBy: { createdAt: 'asc' },
    include: { issues: { select: { id: true, state: true, storyPoints: true } } }
  });
  res.json({ success: true, data: modules });
}));

// POST module
modulesRouter.post('/', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, {
    ...MODULE_FIELDS,
    name: { type: 'string', required: true, nonEmpty: true }
  });

  const module = await prisma.module.create({
    data: {
      name: (body.name as string).trim(),
      layer: (body.layer as string) || 'Layer 1: Ingestion',
      description: (body.description as string) || '',
      leadId: (body.leadId as string) || null
    }
  });
  res.status(201).json({ success: true, data: module });
}));

// PATCH module
modulesRouter.patch('/:id', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, MODULE_FIELDS);
  if (Object.keys(body).length === 0) throw new HttpError(400, 'No updatable fields supplied.');

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) data.name = (body.name as string).trim();
  if (body.layer !== undefined) data.layer = body.layer;
  if (body.description !== undefined) data.description = body.description;
  if (body.leadId !== undefined) data.leadId = body.leadId || null;

  const module = await prisma.module.update({ where: { id: req.params.id as string }, data });
  res.json({ success: true, data: module });
}));

/**
 * DELETE module.
 *
 * The schema cascades module deletion to its issues, which would silently
 * destroy work. Refuse while issues still reference the module unless the caller
 * opts in with ?reassignTo=<moduleId>, which moves them first.
 */
modulesRouter.delete('/:id', asyncRoute(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const reassignTo = typeof req.query.reassignTo === 'string' ? req.query.reassignTo : null;

  const issueCount = await prisma.issue.count({ where: { moduleId: id } });

  if (issueCount > 0) {
    if (!reassignTo) {
      throw new HttpError(
        409,
        `Module still has ${issueCount} issue(s). Move them first, or call again with ?reassignTo=<moduleId>.`
      );
    }
    if (reassignTo === id) {
      throw new HttpError(400, 'reassignTo must be a different module.');
    }
    const target = await prisma.module.findUnique({ where: { id: reassignTo } });
    if (!target) throw new HttpError(400, `Target module ${reassignTo} does not exist.`);

    await prisma.$transaction([
      prisma.issue.updateMany({ where: { moduleId: id }, data: { moduleId: reassignTo } }),
      prisma.module.delete({ where: { id } })
    ]);

    return res.json({
      success: true,
      message: `Module ${id} deleted; ${issueCount} issue(s) reassigned to ${reassignTo}.`
    });
  }

  await prisma.module.delete({ where: { id } });
  res.json({ success: true, message: `Module ${id} deleted.` });
}));
