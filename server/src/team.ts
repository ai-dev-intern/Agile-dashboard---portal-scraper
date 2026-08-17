/**
 * Team roster and issue assignment, shared by the legacy seed and the backlog
 * import so both produce a board that is actually staffed. Without this every
 * issue renders "Unassigned" and the Team view is empty.
 */

import { prisma } from './db.js';

export interface TeamMemberSeed {
  id: string;
  name: string;
  email: string;
  role: string;
  avatarColor: string;
  assignedTrack: string;
  /** Substrings matched against module names to route work to this member. */
  ownsModules: string[];
}

export const TEAM: TeamMemberSeed[] = [
  {
    id: 'usr-lead',
    name: 'Bibin',
    email: 'bibin@college.edu',
    role: 'Lead Architect',
    avatarColor: '#3f7bf6',
    assignedTrack: 'Architecture, CI/CD & Production',
    ownsModules: ['CI/CD Pipeline', 'Cross-cutting']
  },
  {
    id: 'usr-ingest',
    name: 'Arun Kumar',
    email: 'arun@college.edu',
    role: 'Scraper Specialist',
    avatarColor: '#10b981',
    assignedTrack: 'Layer 1: Ingestion & Scrapers',
    ownsModules: ['Ingestion Sources']
  },
  {
    id: 'usr-ml',
    name: 'Divya Nair',
    email: 'divya@college.edu',
    role: 'AI/ML Engineer',
    avatarColor: '#8b5cf6',
    assignedTrack: 'Layer 2: Embeddings & Deduplication',
    ownsModules: ['Curation & Deduplication Engine', 'Solution & Testcase Generation']
  },
  {
    id: 'usr-devops',
    name: 'Rahul Menon',
    email: 'rahul@college.edu',
    role: 'DevOps Engineer',
    avatarColor: '#f59e0b',
    assignedTrack: 'Layer 2: Docker Sandbox & Verification',
    ownsModules: ['Isolated Execution Sandbox', 'Live Production & Delivery']
  },
  {
    id: 'usr-backend',
    name: 'Sneha Pillai',
    email: 'sneha@college.edu',
    role: 'Senior Developer',
    avatarColor: '#06b6d4',
    assignedTrack: 'Layer 3: Taxonomy & Moodle XML',
    ownsModules: ['Taxonomy & Moodle XML']
  },
  {
    id: 'usr-frontend',
    name: 'Karthik R',
    email: 'karthik@college.edu',
    role: 'Frontend & QA',
    avatarColor: '#ec4899',
    assignedTrack: 'Layer 3: Review UI & Tracker Portal',
    ownsModules: ['Staging & Faculty Review UI', 'Agile Tracker Portal']
  }
];

/** Replaces the member table with the standing roster. */
export async function seedTeam() {
  await prisma.member.deleteMany();

  for (const { ownsModules: _ownsModules, ...member } of TEAM) {
    await prisma.member.create({
      data: { ...member, avatarText: member.name.charAt(0).toUpperCase() }
    });
  }

  return TEAM.length;
}

/**
 * Routes every issue to the member who owns its module. Anything unmatched is
 * spread round-robin so no issue is left unassigned.
 */
export async function assignIssuesToTeam() {
  const modules = await prisma.module.findMany();
  const issues = await prisma.issue.findMany();

  const ownerByModuleId = new Map<string, string>();
  for (const mod of modules) {
    const owner = TEAM.find(m => m.ownsModules.some(fragment => mod.name.includes(fragment)));
    if (owner) ownerByModuleId.set(mod.id, owner.id);
  }

  let fallbackIndex = 0;
  let assigned = 0;

  for (const issue of issues) {
    const assigneeId = ownerByModuleId.get(issue.moduleId)
      ?? TEAM[fallbackIndex++ % TEAM.length]!.id;

    await prisma.issue.update({ where: { id: issue.id }, data: { assigneeId } });
    assigned++;
  }

  return assigned;
}
