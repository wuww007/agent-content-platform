import { seedAdminData, cleanupAdminData } from './utils/db-seed';

async function globalSetup() {
  await cleanupAdminData();
  await seedAdminData();
}

export default globalSetup;
