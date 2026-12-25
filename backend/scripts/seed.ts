import { ACHIEVEMENTS } from '../src/modules/progress/policies/achievements.ts';
import { createPool } from '../src/platform/db.ts';
import { config } from '../src/platform/config.ts';

const pool = createPool(config.databaseUrl, config.nodeEnv === 'production');

const TOPICS = [
  { slug: 'dsa', name: 'Data Structures & Algorithms', category: 'programming', levelHint: 'intermediate' },
  {
    slug: 'backend-development',
    name: 'Backend Development',
    category: 'programming',
    levelHint: 'intermediate',
  },
  { slug: 'system-design', name: 'System Design', category: 'engineering', levelHint: 'advanced' },
  { slug: 'frontend', name: 'Frontend Development', category: 'programming', levelHint: 'beginner' },
  { slug: 'ai-ml', name: 'AI / Machine Learning', category: 'data-science', levelHint: 'advanced' },
  { slug: 'database', name: 'Database Engineering', category: 'engineering', levelHint: 'intermediate' },
  { slug: 'devops', name: 'DevOps & Cloud', category: 'engineering', levelHint: 'intermediate' },
];

async function seed() {
  const client = await pool.connect();
  try {
    console.log('Seeding topics...');
    for (const t of TOPICS) {
      await client.query(
        `INSERT INTO topics (slug, name, category, level_hint, is_active)
         VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (slug) DO NOTHING`,
        [t.slug, t.name, t.category, t.levelHint],
      );
    }
    console.log(`  ${TOPICS.length} topics seeded.`);

    console.log('Seeding achievements...');
    for (const a of ACHIEVEMENTS) {
      await client.query(
        `INSERT INTO achievements (code, name, description, rarity, condition_type, condition_value)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO NOTHING`,
        [a.code, a.name, a.description, a.rarity, a.conditionType, a.conditionValue],
      );
    }
    console.log(`  ${ACHIEVEMENTS.length} achievements seeded.`);

    console.log('Seed complete.');
  } catch (error) {
    console.error('Seed failed:', (error as Error).message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

await seed();
