import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';

// Admin only (mounted under /api/admin/courts). Courts are deactivated, never deleted,
// so past bookings keep their court.
export const courtRoutes = Router();

const courtFields = {
  name: z.string().trim().min(1, 'Name is required').max(40),
  type: z.enum(['INDOOR', 'OUTDOOR']),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
};
const courtSchema = z.object(courtFields);
const courtUpdateSchema = z.object(courtFields).partial();
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

courtRoutes.get('/', async (req, res) => {
  res.json({ courts: await prisma.court.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] }) });
});

courtRoutes.post('/', async (req, res) => {
  res.status(201).json({ court: await prisma.court.create({ data: courtSchema.parse(req.body) }) });
});

courtRoutes.patch('/:id', async (req, res) => {
  const data = courtUpdateSchema.parse(req.body);
  res.json({ court: await prisma.court.update({ where: { id: objectId.parse(req.params.id) }, data }) });
});
