import { useQuery } from '@tanstack/react-query';

import { m } from '@/paraglide/messages.js';

type ProgenMe = { planName: string | null; creditsAvailable: number; progenOrigin: string };

/**
 * Hosted proGen Flow header: plan, credits, a way back to proGen and sign out.
 * Replaces upstream's provider-key dialog and GitHub link, which don't apply.
 */
export function ProgenAccountMenu() {
  const me = useQuery({
    queryKey: ['progen', 'me'],
    queryFn: async (): Promise<ProgenMe> => {
      const response = await fetch('/progen/me', { credentials: 'same-origin', headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`proGen account ${response.status}`);
      return response.json();
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
  if (!me.data) return null;
  const { planName, creditsAvailable, progenOrigin } = me.data;
  return (
    <div
      role="group"
      aria-label={m['progen.account.label']()}
      className="flex min-w-0 items-center gap-2 text-xs text-[var(--beat-text-2)]"
    >
      <span className="hidden whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.035] px-3 py-1.5 md:inline">
        {planName ? m['progen.account.plan']({ plan: planName }) : null}
      </span>
      <span className="whitespace-nowrap rounded-full border border-white/[0.09] bg-white/[0.035] px-3 py-1.5 font-medium text-white">
        {m['progen.account.credits']({ count: creditsAvailable.toLocaleString() })}
      </span>
      <a
        href={`${progenOrigin}/home`}
        target="_top"
        className="hidden whitespace-nowrap rounded-full px-2 py-1.5 hover:bg-white/[0.06] hover:text-white lg:inline"
      >
        {m['progen.account.backToProgen']()}
      </a>
      <form method="post" action="/progen/signout" target="_top">
        <button type="submit" className="whitespace-nowrap rounded-full px-2 py-1.5 hover:bg-white/[0.06] hover:text-white">
          {m['progen.account.signOut']()}
        </button>
      </form>
    </div>
  );
}
