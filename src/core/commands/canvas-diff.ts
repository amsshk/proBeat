import type { ProjectSnapshotDocument } from '@/core/projects/project-snapshot';
import type { CanvasOperation } from './canvas-commands';

/** JSON with object keys sorted: the server may store a card's keys in another order. */
const stable = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v as Record<string, unknown>)
            .sort()
            .map((k) => [k, (v as Record<string, unknown>)[k]])
        )
      : v
  );

const equal = (a: unknown, b: unknown) => stable(a) === stable(b);

/**
 * Whether two snapshots hold the same Canvas content. Key order and card order
 * are ignored: commands carry neither, so a saved Canvas can differ from the
 * local one only in them, and a save could never make them match.
 */
export function sameCanvasContent(
  a: ProjectSnapshotDocument | null,
  b: ProjectSnapshotDocument | null
): boolean {
  const byId = (d: ProjectSnapshotDocument | null) =>
    d && { ...d, cards: [...d.cards].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0)) };
  return equal(byId(a), byId(b));
}

/** Layout changes never carry stale card content into a command. */
export function buildCanvasOperations(
  base: ProjectSnapshotDocument | null,
  next: ProjectSnapshotDocument,
  allowEmpty = false
): CanvasOperation[] {
  if (base?.cards.length && !next.cards.length && !allowEmpty) {
    throw new Error('Unconfirmed empty canvas rejected.');
  }
  const previous = new Map(base?.cards.map((card) => [card.id, card]));
  const ids = new Set(next.cards.map((card) => card.id));
  const operations: CanvasOperation[] = [];
  if (!equal(base?.organization, next.organization)) {
    operations.push({
      type: 'set_canvas_organization',
      organization: next.organization ?? null,
    });
  }
  for (const card of base?.cards ?? []) {
    if (!ids.has(card.id))
      operations.push({ type: 'remove_card', cardId: card.id });
  }
  for (const card of next.cards) {
    const frame = next.frames[card.id];
    if (!equal(previous.get(card.id), card)) {
      operations.push({
        type: 'upsert_card',
        card,
        ...(frame ? { frame } : {}),
      });
    } else if (frame && !equal(base?.frames[card.id], frame)) {
      operations.push({ type: 'move_card', cardId: card.id, frame });
    }
  }
  if (!equal(base?.camera, next.camera)) {
    operations.push({ type: 'set_camera', camera: next.camera ?? null });
  }
  if (!equal(base?.workflows?.activeTemplate, next.workflows?.activeTemplate)) {
    operations.push({
      type: 'set_workflow',
      activeTemplate: next.workflows?.activeTemplate ?? null,
    });
  }
  return operations;
}
