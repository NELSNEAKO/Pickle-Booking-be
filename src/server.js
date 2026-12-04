import { app } from './app.js';
import { env } from './config/env.js';
import { prisma } from './config/db.js';
import { startJobs } from './jobs/index.js';

const server = app.listen(env.port, () => {
  console.log(`API listening on http://localhost:${env.port}`);
});
const jobs = startJobs();

async function shutdown() {
  clearInterval(jobs);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
