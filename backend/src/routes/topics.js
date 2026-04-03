import express from 'express';
import { query } from '../db.js';
import { authenticate } from '../middleware/authenticate.js';

const router = express.Router();

router.use(authenticate);

router.get('/trending', async (req, res, next) => {
  try {
    const result = await query(
      `SELECT t.id, t.name, t.category, t.slug, t.level_hint,
              COUNT(DISTINCT rt.room_id) AS room_count,
              COUNT(DISTINCT rm.user_id) AS learner_count
       FROM topics t
       LEFT JOIN room_topics rt ON rt.topic_id = t.id
       LEFT JOIN room_members rm ON rm.room_id = rt.room_id
       WHERE t.is_active = true
       GROUP BY t.id
       ORDER BY room_count DESC, learner_count DESC
       LIMIT 12`,
    );

    res.json({
      ok: true,
      topics: result.rows.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.category,
        slug: r.slug,
        levelHint: r.level_hint,
        roomCount: Number(r.room_count || 0),
        learnerCount: Number(r.learner_count || 0),
      })),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
