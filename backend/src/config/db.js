import pg from 'pg';
import { logTraffic } from '../utils/logger.js';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 10
});

export const connectDB = async () => {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    logTraffic('OUT', 'DB', 'connected', { status: 'ok' });
  } catch (err) {
    logTraffic('OUT', 'DB', 'connection_failed', { error: err.message });
    process.exit(1);
  }
};

export default connectDB;
