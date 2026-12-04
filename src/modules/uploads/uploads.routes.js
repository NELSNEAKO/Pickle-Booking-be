import { Router } from 'express';
import { prisma } from '../../config/db.js';
import { currentUser } from '../../middleware/auth.js';
import { notFound } from '../../utils/httpError.js';

export const uploadRoutes = Router();

// QR codes are public. Payment proofs are visible only to the player who uploaded them and to admins.
uploadRoutes.get('/:id', async (req, res) => {
  if (!/^[a-f0-9]{24}$/i.test(req.params.id)) throw notFound();
  const upload = await prisma.upload.findUnique({ where: { id: req.params.id } });
  if (!upload) throw notFound();

  if (upload.kind === 'PROOF') {
    const user = await currentUser(req);
    const allowed = user && (user.role === 'ADMIN' || user.id === upload.uploadedBy);
    if (!allowed) throw notFound();
    res.set('Cache-Control', 'private, max-age=3600');
  } else {
    res.set('Cache-Control', 'public, max-age=86400');
  }
  res.set('Content-Type', upload.mimeType);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(Buffer.from(upload.data));
});
