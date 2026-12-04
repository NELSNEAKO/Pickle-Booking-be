import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { requireAdmin, requireAuth } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { availabilityRoutes, publicRoutes } from './modules/availability/availability.routes.js';
import { bookingRoutes } from './modules/bookings/bookings.routes.js';
import { courtRoutes } from './modules/courts/courts.routes.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';

export const app = express();

// Proxy hops in front of the app: 1 = the host's load balancer (Render).
// Behind the Vercel /api rewrite as well, set TRUST_PROXY=2 so rate limits see the visitor's IP.
app.set('trust proxy', env.trustProxy);
app.use(helmet());
app.use(cors({ origin: env.clientOrigins, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api', apiLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/availability', availabilityRoutes);
app.use('/api/public', publicRoutes);
app.use('/api/bookings', bookingRoutes);

const admin = express.Router();
admin.use(requireAuth, requireAdmin);
admin.use('/courts', courtRoutes);
admin.use(settingsRoutes);
admin.use(adminRoutes);
app.use('/api/admin', admin);

app.use(notFoundHandler);
app.use(errorHandler);
