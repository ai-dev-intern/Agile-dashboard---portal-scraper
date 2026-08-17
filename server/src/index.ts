// Must be first: populates process.env before any module that reads it is
// evaluated. ESM hoists imports, so a dotenv.config() call further down runs
// after ./db.js has already constructed PrismaClient.
import { PORT, ALLOWED_ORIGINS, API_KEY } from './env.js';

import express from 'express';
import cors from 'cors';
import { asyncRoute, errorHandler, notFound, requireApiKey } from './middleware.js';
import { issuesRouter } from './routes/issues.js';
import { membersRouter } from './routes/members.js';
import { modulesRouter } from './routes/modules.js';
import { cyclesRouter } from './routes/cycles.js';
import { stagingRouter } from './routes/staging.js';
import { aiRouter } from './routes/ai.js';
import { prisma } from './db.js';

const app = express();

// Only the configured frontend origins may call the API. Set ALLOWED_ORIGINS to
// a comma-separated list to add deploy targets; requests with no Origin header
// (curl, server-to-server) are allowed through and gated by the API key instead.
app.use(cors({
  origin(origin, callback) {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
    return callback(new Error(`Origin ${origin} is not allowed by CORS.`));
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key']
}));

app.use(express.json());
app.use(requireApiKey);

// Root route
app.get('/', (_req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>IntelX Platform Backend API</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0c0d0e; color: #f4f4f5; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          .card { background: #17181c; border: 1px solid #27272a; padding: 32px; border-radius: 12px; max-width: 480px; text-align: center; }
          h1 { font-size: 20px; margin-bottom: 8px; color: #3f7bf6; }
          p { color: #a1a1aa; font-size: 14px; line-height: 1.5; }
          a { display: inline-block; margin-top: 16px; background: #3f7bf6; color: white; text-decoration: none; padding: 8px 16px; border-radius: 6px; font-weight: 500; font-size: 13px; }
          .links { display: flex; gap: 8px; justify-content: center; margin-top: 16px; }
          .secondary { background: #27272a; color: #f4f4f5; }
        </style>
      </head>
      <body>
        <div class="card">
          <h1>🚀 IntelX Backend API is Running</h1>
          <p>This is the backend REST API server running on port 3001. For the interactive Agile Dashboard UI, open the frontend application.</p>
          <div class="links">
            <a href="http://localhost:5173" target="_blank">Open Agile Dashboard (Port 5173)</a>
            <a href="/api/health" class="secondary">View API Health</a>
          </div>
        </div>
      </body>
    </html>
  `);
});

// Healthcheck route
app.get('/api/health', asyncRoute(async (_req, res) => {
  const [issuesCount, membersCount] = await Promise.all([
    prisma.issue.count(),
    prisma.member.count()
  ]);
  res.json({
    status: 'healthy',
    serverTime: new Date().toISOString(),
    database: 'connected',
    stats: {
      totalIssues: issuesCount,
      totalMembers: membersCount
    }
  });
}));

// API Routes
app.use('/api/issues', issuesRouter);
app.use('/api/members', membersRouter);
app.use('/api/modules', modulesRouter);
app.use('/api/cycles', cyclesRouter);
app.use('/api/staging', stagingRouter);
app.use('/api/ai', aiRouter);

// Unmatched routes and the global error handler must be registered last.
app.use(notFound);
app.use(errorHandler);

// Start server
app.listen(PORT, () => {
  console.log(`🚀 IntelX Platform Backend Server running on http://localhost:${PORT}`);
  console.log(`📡 Healthcheck available at: http://localhost:${PORT}/api/health`);
  console.log(`🔒 CORS allowlist: ${ALLOWED_ORIGINS.join(', ')}`);
  console.log(API_KEY
    ? '🔑 API key required on mutating requests.'
    : '⚠️  No API_KEY set — mutating routes are unauthenticated (local dev only).');
});
