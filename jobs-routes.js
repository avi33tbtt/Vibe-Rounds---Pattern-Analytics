// VibeRounds Pattern Analytics: job routes (row PJ3, TRACKER rule 10).
//   GET  /api/jobs/:id         progress, partial result and, when done, the result of one job
//   POST /api/jobs/:id/cancel  stop a running job (the worker sees it on its next call)
// Sign-in comes from the gate in security.js (permission app:access). Owner only: the registry (jobs.js) answers 404 for another user's job,
// the same as for an unknown id, and the route refuses when there is no signed-in user. The audit entry (rules job.view and job.cancel in
// security.js) holds the job id, kind, state, step and progress counts only, never a partial, a result or a message.
'use strict';
const { createJobs } = require('./jobs');

const ID = /^[0-9a-f]{8}-[0-9a-f]{16}$/;

function register(app, { jobs, logger = console } = {}) {
  const registry = jobs || app.locals.jobs || createJobs();
  app.locals.jobs = registry;   // heavy-work routes (rows PJ6, PJ8) start their jobs here
  const no = (res, status, code, error) => res.status(status).json({ success: false, code, error });

  const handler = (act) => (req, res) => {
    res.set('Cache-Control', 'no-store');
    const owner = req.user && typeof req.user.email === 'string' ? req.user.email : null;
    if (!owner) return no(res, 403, 'NO_USER', 'Jobs need a signed-in user.');
    const id = req.params.id;
    if (!ID.test(id)) return no(res, 404, 'NO_JOB', 'That job does not exist.');
    try {
      const job = registry[act](id, owner);
      if (!job) return no(res, 404, 'NO_JOB', 'That job does not exist.');
      req.auditDetails = { kind: job.kind, state: job.state, step: job.step, done: job.done, total: job.total };
      res.json({ success: true, job });
    } catch (e) {
      logger.error('Job route failed:', e.code || e.name);
      no(res, 500, 'JOB_FAILED', 'Could not read the job.');
    }
  };
  app.get('/api/jobs/:id', handler('get'));
  app.post('/api/jobs/:id/cancel', handler('cancel'));
}

module.exports = { register };
