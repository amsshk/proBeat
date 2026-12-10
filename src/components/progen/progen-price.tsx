import { useQuery } from '@tanstack/react-query';

import { isProgenFlow } from '@/lib/progen/flow-config';
import { parseSteps, progenPriceKey, type ProgenQuote } from '@/lib/progen/progen-pricing';
import { rememberShownPrice } from '@/lib/progen/shown-price';
import { m } from '@/paraglide/messages.js';

type ProgenPriceProps = {
  modelId?: string | null;
  duration?: string | null;
  outputQuality?: string | null;
  aspectRatio?: string | null;
  hasReference: boolean;
  /** The prompt, for its numbered steps (a brief with steps makes one clip per step). */
  prompt?: string;
};

/** proGen's price for the current settings, shown next to Generate in hosted Flow. Renders nothing locally. */
export function ProgenPrice(props: ProgenPriceProps) {
  if (!isProgenFlow() || !props.modelId?.startsWith('progen-')) return null;
  return <HostedProgenPrice {...props} />;
}

function HostedProgenPrice({
  modelId,
  duration,
  outputQuality,
  aspectRatio,
  hasReference,
  prompt,
}: ProgenPriceProps) {
  const active = true;
  const steps = parseSteps(prompt ?? '').steps.length;
  const key = active ? progenPriceKey({ modelId: modelId!, duration, outputQuality, hasReference, steps }) : '';
  const quote = useQuery({
    queryKey: ['progen', 'quote', key],
    enabled: active,
    staleTime: 20_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<ProgenQuote> => {
      const query = new URLSearchParams({ model: modelId!, ref: hasReference ? '1' : '0', steps: String(steps) });
      if (duration) query.set('duration', duration);
      if (outputQuality) query.set('quality', outputQuality);
      if (aspectRatio) query.set('aspect', aspectRatio);
      const response = await fetch(`/progen/quote?${query}`, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`price ${response.status}`);
      const data = (await response.json()) as ProgenQuote;
      rememberShownPrice(key, data.credits);
      return data;
    },
  });
  if (!active) return null;
  const count = quote.data?.credits.toLocaleString();
  const text = quote.data
    ? modelId === 'progen-dub'
      ? m['progen.price.dub']({ count: count! })
      : quote.data.clips.length > 1
      ? m['progen.price.clips']({ clips: String(quote.data.clips.length), count: count! })
      : m['progen.price.credits']({ count: count! })
    : quote.isError
      ? m['progen.price.unavailable']()
      : m['progen.price.loading']();
  return (
    <span
      role="status"
      aria-live="polite"
      title={m['progen.price.hint']()}
      className="whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.035] px-2.5 py-1 text-[11px] font-medium tabular-nums text-[var(--beat-text-1)]"
      data-progen-price={quote.data?.credits ?? ''}
    >
      {text}
    </span>
  );
}
