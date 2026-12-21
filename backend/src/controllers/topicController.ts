import type { RequestHandler } from 'express';
import type { TopicService } from '../services/topicService.ts';
export function createTopicController(topicService: TopicService) {
  const trending: RequestHandler = async (req, res, next) => {
    try {
      res.json(await topicService.trending());
    } catch (e) {
      next(e);
    }
  };
  return { trending };
}
