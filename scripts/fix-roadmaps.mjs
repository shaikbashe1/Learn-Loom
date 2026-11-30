import { Client } from 'pg';
const client = new Client({ connectionString: process.env.DATABASE_URL });
async function run() {
  await client.connect();
  try {
    await client.query("ALTER TABLE roadmaps ADD COLUMN type text DEFAULT 'Beginner';");
    console.log('Added type column');
  } catch(e) {
    console.error(e.message);
  }
  await client.end();
}
run();
