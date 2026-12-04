import { prisma } from '../../config/db.js';
import { badRequest } from '../../utils/httpError.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

// The file's real type comes from its first bytes, not from what the browser claims.
function detectImageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Accepts a data URL ("data:image/jpeg;base64,...") and returns the validated image bytes.
export function decodeImage(dataUrl) {
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl ?? ''));
  if (!match) throw badRequest('Please upload an image (JPG, PNG or WebP).', 'INVALID_IMAGE');
  const data = Buffer.from(match[1], 'base64');
  if (data.length > MAX_IMAGE_BYTES) throw badRequest('That image is too large (max 2 MB).', 'IMAGE_TOO_LARGE');
  const mimeType = detectImageType(data);
  if (!mimeType) throw badRequest('Please upload an image (JPG, PNG or WebP).', 'INVALID_IMAGE');
  return { mimeType, data };
}

export async function saveImage(kind, dataUrl, uploadedBy, tx = prisma) {
  const { mimeType, data } = decodeImage(dataUrl);
  const upload = await tx.upload.create({ data: { kind, mimeType, size: data.length, data, uploadedBy } });
  return upload.id;
}

export function uploadUrl(id) {
  return id ? `/api/uploads/${id}` : null;
}
