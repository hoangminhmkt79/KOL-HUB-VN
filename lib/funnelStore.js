import { query } from './db';
import { vnToday } from './forecast';

export const bumpFunnel = (step, cast = '', source = 'direct') => query(
  `INSERT INTO funnel_events (day, step, cast_mode, source, n) VALUES ($1,$2,$3,$4,1)
   ON CONFLICT (day, step, cast_mode, source) DO UPDATE SET n = funnel_events.n + 1`,
  [vnToday(), step, cast, source]);
