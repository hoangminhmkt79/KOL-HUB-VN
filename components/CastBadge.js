import { Badge } from './ui';
import { castMeta } from '../lib/cast';

export default function CastBadge({ mode }) {
  const m = castMeta(mode);
  return <Badge tone={m.tone}>{m.icon}{m.l}</Badge>;
}
