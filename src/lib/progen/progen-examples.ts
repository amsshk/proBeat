import { getProgenFlowConfig } from './flow-config';
import { progenService } from './progen-service';

/** A "Made with proGen Flow" example, with absolute proGen URLs the browser can load. */
export type FlowExample = { slot: number; title: string; caption: string; video: string; poster: string | null };

const PATH = /^\/flow-examples\/[1-3]-[0-9a-f]{16}\.(mp4|jpg|png)$/;
let cached: { at: number; items: FlowExample[] } | null = null;

/** The owner's current examples (Super Admin), from proGen. Cached for a minute; never throws. */
export async function flowExamples(user: string): Promise<FlowExample[]> {
  if (cached && Date.now() - cached.at < 60_000) return cached.items;
  try {
    const data = await progenService<{ examples?: unknown }>('examples', { user });
    const origin = getProgenFlowConfig().progenOrigin;
    const items = (Array.isArray(data.examples) ? data.examples : [])
      .filter((x): x is { slot: number; title: string; caption: string; video: string; poster: string | null } =>
        !!x && typeof x === 'object' && PATH.test(String((x as { video?: unknown }).video ?? '')) &&
        ((x as { poster?: unknown }).poster == null || PATH.test(String((x as { poster?: unknown }).poster))))
      .slice(0, 3)
      .map((x) => ({
        slot: Number(x.slot),
        title: String(x.title ?? '').slice(0, 80),
        caption: String(x.caption ?? '').slice(0, 200),
        video: origin + x.video,
        poster: x.poster ? origin + x.poster : null,
      }));
    cached = { at: Date.now(), items };
    return items;
  } catch {
    return cached?.items ?? [];
  }
}

export const forgetFlowExamples = () => {
  cached = null;
};
