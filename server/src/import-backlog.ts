/**
 * Replaces the Agile Tracker board with the full architecture backlog.
 *
 *   npm run db:import
 *
 * Source: server/data/jira-import-backlog.csv (10 epics / 87 stories / 476 pts)
 *
 * Wipes issues, modules and cycles, rebuilds them from the CSV, then seeds the
 * team and assigns every issue. Sequence numbers are assigned explicitly here
 * rather than via the API's max+1 path, so the import stays deterministic.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from './db.js';
import { assignIssuesToTeam, seedTeam } from './team.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSV_PATH = path.resolve(__dirname, '../data/jira-import-backlog.csv');

// ---------------------------------------------------------------- CSV parsing

/** Minimal RFC-4180 parser: honours quoted fields, embedded newlines and "" escapes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field); field = '';
    } else if (ch === '\n') {
      row.push(field); rows.push(row); row = []; field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

// Columns are read positionally: the header ends with two columns both named
// "Labels", so any by-name lookup silently drops one of them.
const COL = { type: 0, summary: 1, epicName: 2, epicLink: 3, description: 4, priority: 5, points: 6 } as const;

// ------------------------------------------------------------ field mapping

const PRIORITY: Record<string, string> = {
  Highest: 'urgent', High: 'high', Medium: 'medium', Low: 'low'
};

interface Parsed {
  description: string;
  acceptanceCriteria: { id: string; text: string; completed: boolean }[];
  technicalNotes: string | null;
}

/**
 * Splits a Jira-wiki description into its three dashboard fields:
 *   body text  →  description
 *   "* " lines under "h3. Acceptance criteria"  →  acceptanceCriteria
 *   "Map reference: ..."  →  technicalNotes
 */
function splitDescription(raw: string): Parsed {
  const [body, rest = ''] = raw.split('h3. Acceptance criteria');

  const criteria: Parsed['acceptanceCriteria'] = [];
  let mapRef: string | null = null;

  for (const line of rest.split('\n').map(l => l.trim())) {
    if (line.startsWith('* ')) {
      criteria.push({ id: `c-${criteria.length + 1}`, text: line.slice(2).trim(), completed: false });
    } else if (line.startsWith('Map reference:')) {
      mapRef = line;
    }
  }

  return {
    description: body.trim(),
    acceptanceCriteria: criteria,
    technicalNotes: mapRef
  };
}

// -------------------------------------------------------------------- cycles

/** Sprint windows and rationale come from BACKLOG.md's sequencing table. */
const CYCLES = [
  { id: 'sprint-0', name: 'Sprint 0: Foundations',      description: 'CI/CD skeleton, repo hygiene, tracker decision — everything else merges through it.', startDate: '2026-08-14', endDate: '2026-08-19', status: 'active' },
  { id: 'sprint-1', name: 'Sprint 1: Ingestion',        description: 'Ingestion + embeddings + tracker portal shell. Unblocks the corpus and gives visibility.', startDate: '2026-08-20', endDate: '2026-09-02', status: 'upcoming' },
  { id: 'sprint-2', name: 'Sprint 2: Dedup & Strategy', description: 'Dedup gate + strategy detection. The 0.85 threshold needs real data to tune.',           startDate: '2026-09-03', endDate: '2026-09-16', status: 'upcoming' },
  { id: 'sprint-3', name: 'Sprint 3: Sandbox',          description: 'Sandbox + verification. Longest pole; nothing reaches staging without it.',              startDate: '2026-09-17', endDate: '2026-09-30', status: 'upcoming' },
  { id: 'sprint-4', name: 'Sprint 4: Moodle XML',       description: 'Moodle XML + staging DB. First externally visible artefact.',                            startDate: '2026-10-01', endDate: '2026-10-14', status: 'upcoming' },
  { id: 'sprint-5', name: 'Sprint 5: Faculty Review',   description: 'Faculty review UI + promotion. Closes the approve-to-live loop.',                        startDate: '2026-10-15', endDate: '2026-10-28', status: 'upcoming' },
  { id: 'sprint-6', name: 'Sprint 6: Production',       description: 'Production, load test, hardening. Before placement season, not during.',                  startDate: '2026-10-29', endDate: '2026-11-11', status: 'upcoming' },
  { id: 'ongoing',  name: 'Ongoing: Cross-cutting',     description: 'Observability, security and documentation work with no fixed sprint window.',            startDate: '2026-08-14', endDate: '2026-11-11', status: 'upcoming' }
];

/** "Suggested window: Sprint 4-5" → sprint-4. Ranges start in their first sprint. */
function cycleIdForWindow(window: string): string {
  if (/ongoing/i.test(window)) return 'ongoing';
  const first = window.match(/Sprint\s+(\d+)/i);
  return first ? `sprint-${first[1]}` : 'sprint-1';
}

// Display order for the board: architecture Box 1-8, then the two epics that
// share Box 7 / span all rows.
const MODULE_ORDER = [
  'Ingestion Sources',
  'Curation & Deduplication Engine',
  'Solution & Testcase Generation',
  'Isolated Execution Sandbox',
  'Taxonomy & Moodle XML',
  'Staging & Faculty Review UI',
  'CI/CD Pipeline',
  'Live Production & Delivery',
  'Agile Tracker Portal (Dashboard)',
  'Cross-cutting: Observability, Security, Docs'
];

/**
 * Two issues exist on the current board with no counterpart in the CSV. They are
 * carried over rather than dropped by the replace.
 */
const CARRIED_OVER = [
  {
    title: 'Automated Daily Build & Regression Check (.github/workflows/daily-build.yml)',
    description: 'Scheduled daily workflow running at 6:00 AM IST (00:30 UTC) to verify full system compilation health and regression safety.',
    priority: 'high',
    storyPoints: 3,
    moduleName: 'CI/CD Pipeline',
    cycleId: 'sprint-0',
    acceptanceCriteria: [
      { id: 'c-1', text: 'Triggers on cron: 30 0 * * * and workflow_dispatch', completed: false },
      { id: 'c-2', text: 'Emits daily build health telemetry to dashboard', completed: false }
    ],
    technicalNotes: 'Carried over from the original board; not present in the imported backlog.'
  },
  {
    title: 'Tuesday Kovion Showcase Live Demonstration Dry Run',
    description: 'Execute end-to-end rehearsal demonstrating raw prompt intake -> RTX 5070 AI deduplication -> Docker 10/10 check -> checkbox curation -> Moodle XML export -> CI/CD green badge.',
    priority: 'urgent',
    storyPoints: 8,
    moduleName: 'Live Production & Delivery',
    cycleId: 'sprint-0',
    acceptanceCriteria: [
      { id: 'c-1', text: 'Demonstration completes in < 4 minutes', completed: false },
      { id: 'c-2', text: 'Green CI/CD status badge verified', completed: false },
      { id: 'c-3', text: 'Staging to live promotion demonstrated cleanly', completed: false }
    ],
    technicalNotes: 'Carried over from the original board; not present in the imported backlog.'
  }
];

// ---------------------------------------------------------------------- main

async function main() {
  if (!fs.existsSync(CSV_PATH)) {
    throw new Error(`Backlog CSV not found at ${CSV_PATH}`);
  }

  const rows = parseCsv(fs.readFileSync(CSV_PATH, 'utf8')).slice(1);
  const epicRows = rows.filter(r => r[COL.type] === 'Epic');
  const storyRows = rows.filter(r => r[COL.type] === 'Story');

  console.log(`Parsed ${epicRows.length} epics and ${storyRows.length} stories from CSV.`);

  // Validate before touching the database.
  const epicNames = new Set(epicRows.map(r => r[COL.epicName]));
  const orphans = storyRows.filter(r => !epicNames.has(r[COL.epicLink]));
  if (orphans.length) {
    throw new Error(`${orphans.length} stories reference an unknown epic: ${orphans.map(r => r[COL.summary]).join(', ')}`);
  }
  const missingOrder = [...epicNames].filter(n => !MODULE_ORDER.includes(n));
  if (missingOrder.length) {
    throw new Error(`Epic(s) absent from MODULE_ORDER: ${missingOrder.join(', ')}`);
  }

  // --- wipe (the roster is rebuilt at the end, once issues exist) ----------
  const before = await prisma.issue.count();
  await prisma.issue.deleteMany();
  await prisma.module.deleteMany();
  await prisma.cycle.deleteMany();
  console.log(`Cleared ${before} existing issues, plus all modules and cycles.`);

  // --- cycles --------------------------------------------------------------
  await prisma.cycle.createMany({ data: CYCLES });
  console.log(`Created ${CYCLES.length} cycles.`);

  // --- modules -------------------------------------------------------------
  const moduleIdByEpic = new Map<string, string>();
  const windowByEpic = new Map<string, string>();

  for (const [index, name] of MODULE_ORDER.entries()) {
    const epic = epicRows.find(r => r[COL.epicName] === name)!;
    const desc = epic[COL.description];
    const layer = (desc.match(/Architecture map reference:\s*(.+)/) || [, 'All rows'])[1].trim();
    const window = (desc.match(/Suggested window:\s*(.+)/) || [, 'Sprint 1'])[1].trim();
    const stats = (desc.match(/Stories:.*/) || [''])[0].trim();

    const id = `mod-${index + 1}`;
    await prisma.module.create({
      data: {
        id,
        name: `${index + 1}. ${name}`,
        layer,
        description: `${layer} · ${window}${stats ? ` · ${stats}` : ''}`
      }
    });

    moduleIdByEpic.set(name, id);
    windowByEpic.set(name, window);
  }
  console.log(`Created ${MODULE_ORDER.length} modules.`);

  // --- issues --------------------------------------------------------------
  // Ordered by module so PRTL numbers follow the architecture, not CSV order.
  const ordered = MODULE_ORDER.flatMap(name => storyRows.filter(r => r[COL.epicLink] === name));

  let seq = 0;
  for (const row of ordered) {
    const epicName = row[COL.epicLink];
    const { description, acceptanceCriteria, technicalNotes } = splitDescription(row[COL.description]);
    seq++;

    await prisma.issue.create({
      data: {
        sequenceId: seq,
        key: `PRTL-${seq}`,
        title: row[COL.summary].trim(),
        description,
        state: 'todo',
        priority: PRIORITY[row[COL.priority]] ?? 'medium',
        moduleId: moduleIdByEpic.get(epicName)!,
        cycleId: cycleIdForWindow(windowByEpic.get(epicName)!),
        storyPoints: Number(row[COL.points]) || 3,
        acceptanceCriteria: JSON.stringify(acceptanceCriteria),
        technicalNotes
      }
    });
  }
  console.log(`Imported ${seq} stories from the backlog.`);

  for (const item of CARRIED_OVER) {
    seq++;
    await prisma.issue.create({
      data: {
        sequenceId: seq,
        key: `PRTL-${seq}`,
        title: item.title,
        description: item.description,
        state: 'todo',
        priority: item.priority,
        moduleId: moduleIdByEpic.get(item.moduleName)!,
        cycleId: item.cycleId,
        storyPoints: item.storyPoints,
        acceptanceCriteria: JSON.stringify(item.acceptanceCriteria),
        technicalNotes: item.technicalNotes
      }
    });
  }
  console.log(`Carried over ${CARRIED_OVER.length} issues from the previous board.`);

  // --- team ----------------------------------------------------------------
  const memberCount = await seedTeam();
  const assigned = await assignIssuesToTeam();
  console.log(`Created ${memberCount} team members and assigned ${assigned} issues.`);

  // --- report --------------------------------------------------------------
  const issues = await prisma.issue.findMany({ include: { module: true } });
  const points = issues.reduce((sum, i) => sum + i.storyPoints, 0);

  console.log(`\nBoard now holds ${issues.length} issues / ${points} points across ${MODULE_ORDER.length} modules:`);
  for (const name of MODULE_ORDER) {
    const mine = issues.filter(i => i.module.name.endsWith(name));
    console.log(`  ${mine[0]?.module.name.padEnd(48)} ${String(mine.length).padStart(2)} issues  ${String(mine.reduce((s, i) => s + i.storyPoints, 0)).padStart(3)} pts`);
  }
}

main()
  .catch(err => { console.error('\nImport failed:', err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
