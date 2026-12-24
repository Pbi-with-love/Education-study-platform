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

const ACHIEVEMENTS = [
  // Room milestones (already in rooms.js — safe to re-seed via ON CONFLICT DO NOTHING)
  {
    code: 'first_room',
    name: 'First Step',
    description: 'Joined your first study room',
    rarity: 'common',
    conditionType: 'rooms',
    conditionValue: 1,
  },
  {
    code: 'five_rooms',
    name: 'Regular',
    description: 'Joined 5 different study rooms',
    rarity: 'common',
    conditionType: 'rooms',
    conditionValue: 5,
  },
  {
    code: 'ten_rooms',
    name: 'Dedicated Learner',
    description: 'Joined 10 different study rooms',
    rarity: 'rare',
    conditionType: 'rooms',
    conditionValue: 10,
  },
  {
    code: 'twenty_five_rooms',
    name: 'Study Veteran',
    description: 'Joined 25 different study rooms',
    rarity: 'epic',
    conditionType: 'rooms',
    conditionValue: 25,
  },
  // Streak achievements
  {
    code: 'streak_3',
    name: 'On a Roll',
    description: 'Maintained a 3-day study streak',
    rarity: 'common',
    conditionType: 'streak',
    conditionValue: 3,
  },
  {
    code: 'streak_7',
    name: 'Week Warrior',
    description: 'Maintained a 7-day study streak',
    rarity: 'rare',
    conditionType: 'streak',
    conditionValue: 7,
  },
  // Message achievements
  {
    code: 'messages_50',
    name: 'Communicator',
    description: 'Sent 50 messages in study rooms',
    rarity: 'common',
    conditionType: 'contributions',
    conditionValue: 50,
  },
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
