// Seed a local JSON-backed user. Useful when the API isn't running yet.
//
// Usage:
//   cd server
//   pnpm tsx src/seed.ts ben@mrqa.ai 'your-password' 'Ben'
//
// Or with no args to seed the defaults below.

import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { connectDb, col } from './db.js';

async function main() {
  const [, , emailArg, passwordArg, nameArg] = process.argv;
  const email = (emailArg || 'ben@mrqa.ai').toLowerCase();
  const password = passwordArg || 'changeme123';
  const name = nameArg || 'Ben';

  await connectDb();
  console.log(`[seed] connected to local JSON database`);

  const existing = await col.users().findOne({ email });
  if (existing) {
    console.log(`[seed] user already exists: ${email} (id=${existing._id})`);
    return;
  }

  const id = randomUUID();
  await col.users().insertOne({
    _id: id,
    email,
    password_hash: bcrypt.hashSync(password, 10),
    name,
    created_at: Date.now(),
  });
  console.log(`[seed] created user`);
  console.log(`        id:       ${id}`);
  console.log(`        email:    ${email}`);
  console.log(`        password: ${password}`);
  console.log(`        name:     ${name}`);
}

main().catch((err) => {
  console.error('[seed] failed:', err);
  process.exit(1);
});
