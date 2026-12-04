import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/db.js';
import { badRequest, notFound } from '../../utils/httpError.js';
import { saveImage, uploadUrl } from '../uploads/uploads.service.js';

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');

function toJson(m) {
  return {
    id: m.id,
    label: m.label,
    accountName: m.accountName,
    accountNumber: m.accountNumber,
    qrUrl: uploadUrl(m.qrUploadId),
    isActive: m.isActive,
    sortOrder: m.sortOrder,
  };
}

export function listActivePaymentMethods() {
  return prisma.paymentMethod.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
}

// Public: shown on the checkout payment step.
export const publicPaymentRoutes = Router();
publicPaymentRoutes.get('/payment-methods', async (req, res) => {
  res.json({ methods: (await listActivePaymentMethods()).map(toJson) });
});

// Admin (mounted under /api/admin/payment-methods). QR images arrive as data URLs.
export const adminPaymentRoutes = Router();

const fields = {
  label: z.string().trim().min(1, 'Name is required').max(30),
  accountName: z.string().trim().max(60),
  accountNumber: z.string().trim().max(40),
  isActive: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
};

adminPaymentRoutes.get('/', async (req, res) => {
  const methods = await prisma.paymentMethod.findMany({ orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  res.json({ methods: methods.map(toJson) });
});

adminPaymentRoutes.post('/', async (req, res) => {
  const body = z
    .object({ ...fields, accountName: fields.accountName.default(''), accountNumber: fields.accountNumber.default(''), isActive: fields.isActive.default(true), sortOrder: fields.sortOrder.default(0), qrImage: z.string().min(1, 'Upload the QR code image') })
    .parse(req.body);
  const { qrImage, ...data } = body;
  const qrUploadId = await saveImage('QR', qrImage, req.user.id);
  const method = await prisma.paymentMethod.create({ data: { ...data, qrUploadId } });
  res.status(201).json({ method: toJson(method) });
});

adminPaymentRoutes.patch('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const body = z.object({ ...fields, qrImage: z.string() }).partial().parse(req.body);
  const existing = await prisma.paymentMethod.findUnique({ where: { id } });
  if (!existing) throw notFound('Payment method not found.');
  const { qrImage, ...data } = body;
  if (qrImage) data.qrUploadId = await saveImage('QR', qrImage, req.user.id);
  const method = await prisma.paymentMethod.update({ where: { id }, data });
  if (qrImage) await prisma.upload.delete({ where: { id: existing.qrUploadId } }).catch(() => {});
  res.json({ method: toJson(method) });
});

adminPaymentRoutes.delete('/:id', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const existing = await prisma.paymentMethod.findUnique({ where: { id } });
  if (!existing) throw notFound('Payment method not found.');
  if ((await prisma.paymentMethod.count({ where: { isActive: true } })) === 1 && existing.isActive) {
    throw badRequest('Keep at least one active payment method, or players cannot book.', 'LAST_METHOD');
  }
  await prisma.paymentMethod.delete({ where: { id } });
  await prisma.upload.delete({ where: { id: existing.qrUploadId } }).catch(() => {});
  res.json({ ok: true });
});
