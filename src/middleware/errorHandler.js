import { ZodError } from 'zod';
import { HttpError } from '../utils/httpError.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    const field = issue?.path?.join('.');
    return res.status(400).json({
      error: field ? `${field}: ${issue.message}` : issue?.message || 'Invalid input',
      code: 'VALIDATION',
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  if (err?.code === 'P2025') return res.status(404).json({ error: 'Not found' });
  if (err?.code === 'P2002') return res.status(409).json({ error: 'Already exists', code: 'CONFLICT' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });

  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}
