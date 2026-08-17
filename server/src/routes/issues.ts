import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import { asyncRoute, HttpError, validateBody, type Schema } from '../middleware.js';

export const issuesRouter = Router();

const STATES = ['backlog', 'todo', 'in_progress', 'in_review', 'done'] as const;
const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'] as const;

const ISSUE_FIELDS: Schema = {
  title: { type: 'string', nonEmpty: true },
  description: { type: 'string' },
  state: { type: 'string', oneOf: STATES },
  priority: { type: 'string', oneOf: PRIORITIES },
  moduleId: { type: 'string', nonEmpty: true },
  cycleId: { type: 'string', nonEmpty: true },
  assigneeId: { type: 'string' },
  storyPoints: { type: 'number' },
  acceptanceCriteria: { type: 'array' },
  technicalNotes: { type: 'string' }
};

/**
 * acceptanceCriteria is stored as a JSON string. A single malformed row must not
 * take down the whole list, so parsing falls back to [] and logs the offender.
 */
function parseCriteria(issue: { id: string; key: string; acceptanceCriteria: string }) {
  try {
    const parsed = JSON.parse(issue.acceptanceCriteria || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    console.error(`[issues] Malformed acceptanceCriteria on ${issue.key} (${issue.id}) — falling back to [].`);
    return [];
  }
}

// GET all issues
issuesRouter.get('/', asyncRoute(async (req: Request, res: Response) => {
  const { state, priority, moduleId, assigneeId, cycleId } = req.query;
  const where: Record<string, string> = {};
  if (typeof state === 'string') where.state = state;
  if (typeof priority === 'string') where.priority = priority;
  if (typeof moduleId === 'string') where.moduleId = moduleId;
  if (typeof assigneeId === 'string') where.assigneeId = assigneeId;
  if (typeof cycleId === 'string') where.cycleId = cycleId;

  const issues = await prisma.issue.findMany({
    where,
    orderBy: { sequenceId: 'asc' },
    include: { assignee: true, module: true, cycle: true }
  });

  res.json({
    success: true,
    data: issues.map(i => ({ ...i, acceptanceCriteria: parseCriteria(i) }))
  });
}));

// POST create issue
issuesRouter.post('/', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, {
    ...ISSUE_FIELDS,
    title: { type: 'string', required: true, nonEmpty: true },
    moduleId: { type: 'string', required: true, nonEmpty: true },
    cycleId: { type: 'string', required: true, nonEmpty: true }
  });

  // Derive from the current maximum, not from a count: counting produces a
  // duplicate key as soon as anything has been deleted.
  const created = await prisma.$transaction(async tx => {
    const { _max } = await tx.issue.aggregate({ _max: { sequenceId: true } });
    const sequenceId = (_max.sequenceId ?? 0) + 1;

    return tx.issue.create({
      data: {
        sequenceId,
        key: `PRTL-${sequenceId}`,
        title: (body.title as string).trim(),
        description: ((body.description as string) ?? '').trim(),
        state: (body.state as string) ?? 'todo',
        priority: (body.priority as string) ?? 'medium',
        moduleId: body.moduleId as string,
        cycleId: body.cycleId as string,
        assigneeId: (body.assigneeId as string) || null,
        storyPoints: Number(body.storyPoints) || 3,
        acceptanceCriteria: JSON.stringify(body.acceptanceCriteria ?? []),
        technicalNotes: (body.technicalNotes as string) || null
      },
      include: { assignee: true, module: true, cycle: true }
    });
  });

  res.status(201).json({
    success: true,
    data: { ...created, acceptanceCriteria: parseCriteria(created) }
  });
}));

// PATCH update issue
issuesRouter.patch('/:id', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, ISSUE_FIELDS);
  if (Object.keys(body).length === 0) {
    throw new HttpError(400, 'No updatable fields supplied.');
  }

  const data: Record<string, unknown> = {};
  if (body.title !== undefined) data.title = (body.title as string).trim();
  if (body.description !== undefined) data.description = (body.description as string).trim();
  if (body.state !== undefined) data.state = body.state;
  if (body.priority !== undefined) data.priority = body.priority;
  if (body.moduleId !== undefined) data.moduleId = body.moduleId;
  if (body.cycleId !== undefined) data.cycleId = body.cycleId;
  if (body.assigneeId !== undefined) data.assigneeId = body.assigneeId || null;
  if (body.storyPoints !== undefined) data.storyPoints = Number(body.storyPoints);
  if (body.acceptanceCriteria !== undefined) data.acceptanceCriteria = JSON.stringify(body.acceptanceCriteria);
  if (body.technicalNotes !== undefined) data.technicalNotes = body.technicalNotes;

  const updated = await prisma.issue.update({
    where: { id: req.params.id as string },
    data,
    include: { assignee: true, module: true, cycle: true }
  });

  res.json({
    success: true,
    data: { ...updated, acceptanceCriteria: parseCriteria(updated) }
  });
}));

// DELETE issue
issuesRouter.delete('/:id', asyncRoute(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  await prisma.issue.delete({ where: { id } });
  res.json({ success: true, message: `Issue ${id} deleted successfully.` });
}));
