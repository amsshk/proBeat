import { useEffect, useState } from 'react';

import { isProgenFlow } from '@/lib/progen/flow-config';
import type { FlowExample } from '@/lib/progen/progen-examples';
import { fetchWorkspaceProjects } from '@/core/workspace-lib/app/workspace-client-api';
import { m } from '@/paraglide/messages.js';

/** "Made with proGen Flow" examples on Flow's empty state (hosted Flow only; the owner picks them in Super Admin). */
export function FlowExamplesStrip({ onlyWithoutProjects = false }: { onlyWithoutProjects?: boolean }) {
  if (!isProgenFlow()) return null;
  return <HostedFlowExamples onlyWithoutProjects={onlyWithoutProjects} />;
}

function HostedFlowExamples({ onlyWithoutProjects }: { onlyWithoutProjects: boolean }) {
  const [items, setItems] = useState<FlowExample[]>([]);
  useEffect(() => {
    let live = true;
    // Home shows the examples only until the customer has a project (Flow's empty state).
    const noProjects = onlyWithoutProjects
      ? fetchWorkspaceProjects().then((d) => d.projects.length === 0, () => false)
      : Promise.resolve(true);
    noProjects
      .then((show) => (show ? fetch('/progen/examples', { headers: { accept: 'application/json' } }) : null))
      .then((r) => (r && r.ok ? r.json() : { examples: [] }))
      .then((d: { examples?: FlowExample[] }) => {
        if (live) setItems(Array.isArray(d.examples) ? d.examples : []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [onlyWithoutProjects]);
  if (!items.length) return null;
  const label = m['progen.examples.label']();
  return (
    <section aria-label={label} className="mx-auto mt-8 w-full max-w-4xl text-left" data-flow-examples={items.length}>
      <h3 className="mb-3 text-[13px] font-semibold text-white">{label}</h3>
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
        {items.map((x) => (
          <figure key={x.slot} className="m-0">
            <div className="relative overflow-hidden rounded-[var(--beat-radius-sm)] border border-white/[0.08] bg-black">
              <video
                src={x.video}
                poster={x.poster ?? undefined}
                controls
                muted
                playsInline
                preload="metadata"
                className="block max-h-[360px] w-full object-contain"
              />
              <span className="pointer-events-none absolute left-2 top-2 rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] text-[#e9e3ff]">
                {label}
              </span>
            </div>
            <figcaption className="mt-2 text-[12px] text-white">
              {x.title}
              {x.caption ? <span className="block text-[var(--beat-text-2)]">{x.caption}</span> : null}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
