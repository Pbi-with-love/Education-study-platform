import { z } from 'zod';

// PostgreSQL text cannot represent a NUL character.
export const inputText = (error?: string) => z.string({ error }).refine(value => !value.includes('\0'), 'Invalid text.');
