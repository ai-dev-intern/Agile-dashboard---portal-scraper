import { Router, Request, Response } from 'express';
import { prisma } from '../db.js';
import { asyncRoute, HttpError, validateBody, type Schema } from '../middleware.js';

export const membersRouter = Router();

const MEMBER_FIELDS: Schema = {
  name: { type: 'string', nonEmpty: true },
  email: { type: 'string' },
  role: { type: 'string' },
  avatarColor: { type: 'string' },
  assignedTrack: { type: 'string' }
};

// GET all members
membersRouter.get('/', asyncRoute(async (_req: Request, res: Response) => {
  const members = await prisma.member.findMany({
    orderBy: { createdAt: 'asc' },
    include: { issues: { select: { id: true, state: true, storyPoints: true } } }
  });
  res.json({ success: true, data: members });
}));

// POST register member
membersRouter.post('/', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, {
    ...MEMBER_FIELDS,
    name: { type: 'string', required: true, nonEmpty: true }
  });

  const cleanName = (body.name as string).trim();
  const cleanEmail = ((body.email as string) || '').trim()
    || `${cleanName.toLowerCase().replace(/\s+/g, '')}@college.edu`;

  const member = await prisma.member.create({
    data: {
      name: cleanName,
      email: cleanEmail,
      role: (body.role as string) || 'Junior Developer',
      avatarText: cleanName.charAt(0).toUpperCase(),
      avatarColor: (body.avatarColor as string) || '#3f7bf6',
      assignedTrack: (body.assignedTrack as string) || 'General Development'
    }
  });

  res.status(201).json({ success: true, data: member });
}));

// PATCH member
membersRouter.patch('/:id', asyncRoute(async (req: Request, res: Response) => {
  const body = validateBody(req.body, MEMBER_FIELDS);
  if (Object.keys(body).length === 0) throw new HttpError(400, 'No updatable fields supplied.');

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const cleanName = (body.name as string).trim();
    data.name = cleanName;
    data.avatarText = cleanName.charAt(0).toUpperCase();
  }
  if (body.email !== undefined) data.email = body.email;
  if (body.role !== undefined) data.role = body.role;
  if (body.avatarColor !== undefined) data.avatarColor = body.avatarColor;
  if (body.assignedTrack !== undefined) data.assignedTrack = body.assignedTrack;

  const member = await prisma.member.update({ where: { id: req.params.id as string }, data });
  res.json({ success: true, data: member });
}));

/**
 * DELETE member. Issues keep existing — the relation is onDelete: SetNull, so
 * their assignee simply clears. Reported back so the UI can reconcile.
 */
membersRouter.delete('/:id', asyncRoute(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const unassigned = await prisma.issue.count({ where: { assigneeId: id } });

  await prisma.member.delete({ where: { id } });

  res.json({
    success: true,
    message: `Member ${id} removed. ${unassigned} issue(s) are now unassigned.`,
    unassignedIssues: unassigned
  });
}));
