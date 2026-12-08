/**
 * Creates (or resets) a sample EXTERNAL account that can sign in with email +
 * password on the CareOne login page, and optionally adds it to a project.
 *
 * LOCAL / TEST DATABASES ONLY. Reads DATABASE_URL from apps/api/.env.
 *
 * Usage (from apps/api):
 *   pnpm account:sample                                   # sample.user@example.test, random password
 *   pnpm account:sample --email qa1@example.test --name "QA One" --project TM --role Member
 *   pnpm account:sample --project TM --role PM --save ../../devspec/improve/testing.md
 *
 * Options:
 *   --email <email>     default sample.user@example.test
 *   --name <name>       display name, default "Sample User"
 *   --password <pw>     min 8 chars; default: a random one is generated
 *   --project <PREFIX>  project prefix (e.g. TM) to add the user to
 *   --role <name>       role name in that project, default: the project's default role (Member)
 *   --save <file>       append the credentials to this file (gitignored!) instead of printing the password
 *
 * Re-running with the same email resets that account's password and keeps it ACTIVE.
 * It refuses to touch an INTERNAL (Keycloak) user.
 */
import 'dotenv/config';
import * as fs from 'fs';
import { randomBytes } from 'crypto';
import { hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

function args(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    out[key] = val;
  }
  return out;
}

function fail(msg: string): never {
  console.error(`✖ ${msg}`);
  process.exit(1);
}

async function main() {
  const a = args(process.argv.slice(2));
  const email = (a.email ?? 'sample.user@example.test').trim().toLowerCase();
  const name = a.name ?? 'Sample User';
  const generated = !a.password;
  const password = a.password ?? `Sample-${randomBytes(6).toString('base64url')}1`;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(`Invalid email: ${email}`);
  if (password.length < 8) fail('Password must be at least 8 characters');
  if (!process.env.DATABASE_URL) fail('DATABASE_URL is not set (expected in apps/api/.env)');

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  } as ConstructorParameters<typeof PrismaClient>[0]);

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.userType !== 'EXTERNAL') {
      fail(`${email} is an INTERNAL (Keycloak) user; pick another email`);
    }

    const passwordHash = await hash(password);
    const user = await prisma.user.upsert({
      where: { email },
      create: {
        email,
        username: email.split('@')[0],
        name,
        userType: 'EXTERNAL',
        status: 'ACTIVE',
        passwordHash,
      },
      update: { name, status: 'ACTIVE', passwordHash, pwResetTokenHash: null, pwResetTokenExp: null },
    });
    console.log(`✔ ${existing ? 'Reset' : 'Created'} account ${user.email} (id ${user.id})`);

    let membership = '';
    if (a.project) {
      const project = await prisma.project.findFirst({
        where: { prefix: a.project.toUpperCase(), deletedAt: null },
        include: { customRoles: true },
      });
      if (!project) fail(`Project with prefix ${a.project} not found`);
      const role = a.role
        ? project.customRoles.find((r) => r.name.toLowerCase() === a.role.toLowerCase())
        : project.customRoles.find((r) => r.isDefault);
      if (!role) {
        fail(`Role "${a.role ?? '(default)'}" not found. Roles: ${project.customRoles.map((r) => r.name).join(', ')}`);
      }
      await prisma.projectMember.upsert({
        where: { projectId_userId: { projectId: project.id, userId: user.id } },
        create: { projectId: project.id, userId: user.id, roleId: role.id },
        update: { roleId: role.id },
      });
      membership = `${project.name} (${project.prefix}) as ${role.name}`;
      console.log(`✔ Member of ${membership}`);
    }

    if (a.save) {
      const block = [
        '',
        `## CareOne sample account (${email})`,
        `_captured: ${new Date().toISOString().slice(0, 10)} by apps/api/scripts/create-sample-account.ts_`,
        '',
        'url: http://localhost:5173 (sign in with email, not "company account")',
        `user: ${email}`,
        `pass: ${password}`,
        membership ? `project: ${membership}` : 'project: none',
        '',
      ].join('\n');
      fs.appendFileSync(a.save, block);
      console.log(`✔ Credentials appended to ${a.save} (password not printed)`);
    } else {
      console.log(`  password: ${generated ? password : '(the one you passed)'}`);
    }
    console.log('  Sign in at http://localhost:5173 with email + password.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => fail(e instanceof Error ? e.message : String(e)));
