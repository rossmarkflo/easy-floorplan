/**
 * Devices that follow a room (FloorItem.follow): a person's photo floating in
 * the room a presence sensor puts them in, a vacuum's badge in the room it is
 * cleaning. The sensor's state names the room; the device is drawn at that
 * room's label point (or an explicit `at` position) and glides there.
 *
 * Or a live position (#216): an attribute holding coordinates, mapped onto
 * the plan through two or three reference points.
 *
 * Pure functions only, for the node suite; the card applies the result.
 */
import type { Area, FloorItem, FollowPoint, RenderHass } from "./types";
import { areaLabelPoint } from "./render";

export const DEFAULT_FOLLOW_SPACING = 44;

const norm = (s: string) => s.trim().toLowerCase();

type Pt = [number, number];
const finite = (...n: unknown[]) => n.every((v) => typeof v === "number" && Number.isFinite(v));

/**
 * Coordinates out of an attribute value: `{x, y}`, `[x, y]`, or text with two
 * numbers ("1200, 3400", "(1200, 3400, a = 8)"). Anything else is no position.
 */
export function readPosition(v: unknown): Pt | null {
  if (Array.isArray(v)) return finite(v[0], v[1]) ? [v[0], v[1]] : null;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return finite(o.x, o.y) ? [o.x as number, o.y as number] : null;
  }
  if (typeof v === "string") {
    const n = v.match(/-?\d+(?:\.\d+)?/g);
    return n && n.length >= 2 ? [Number(n[0]), Number(n[1])] : null;
  }
  return null;
}

/**
 * The map from the entity's coordinates to the plan that `points` describe,
 * or null when they do not pin one down. Two points: scale, rotation and
 * offset (a similarity). Three: a full affine map, which also takes a
 * mirrored axis or different scales across and down — robot maps often count
 * y upwards while the plan counts it down.
 */
export function pointsTransform(points: readonly FollowPoint[] | undefined): ((p: Pt) => Pt) | null {
  const ok = (points ?? []).filter((p) => finite(p?.from?.[0], p?.from?.[1], p?.to?.[0], p?.to?.[1]));
  if (ok.length >= 3) {
    const [a, b, c] = ok;
    const [x1, y1] = a.from, [x2, y2] = b.from, [x3, y3] = c.from;
    const det = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(det) > 1e-9) {
      // Solve u = A·x + B·y + C (and the same for v) through the three points.
      const solve = (u1: number, u2: number, u3: number) => {
        const A = ((u2 - u1) * (y3 - y1) - (u3 - u1) * (y2 - y1)) / det;
        const B = ((x2 - x1) * (u3 - u1) - (x3 - x1) * (u2 - u1)) / det;
        return [A, B, u1 - A * x1 - B * y1];
      };
      const [a1, b1, c1] = solve(a.to[0], b.to[0], c.to[0]);
      const [a2, b2, c2] = solve(a.to[1], b.to[1], c.to[1]);
      return ([x, y]) => [a1 * x + b1 * y + c1, a2 * x + b2 * y + c2];
    }
    // Three points on one line say no more than two of them.
  }
  if (ok.length < 2) return null;
  const [a, b] = ok;
  const dx = b.from[0] - a.from[0], dy = b.from[1] - a.from[1];
  const d2 = dx * dx + dy * dy;
  if (d2 < 1e-12) return null;
  const ux = b.to[0] - a.to[0], uy = b.to[1] - a.to[1];
  // (ux + i·uy) / (dx + i·dy): one complex factor is the scale and the turn.
  const re = (ux * dx + uy * dy) / d2, im = (uy * dx - ux * dy) / d2;
  return ([x, y]) => {
    const px = x - a.from[0], py = y - a.from[1];
    return [a.to[0] + re * px - im * py, a.to[1] + im * px + re * py];
  };
}

/** Where a following device's room is, or null when its state names none. */
export function followTarget(
  item: Pick<FloorItem, "follow"> & { id?: string },
  areas: readonly Area[] | undefined,
  hass: Pick<RenderHass, "states"> | undefined,
): { key: string; x: number; y: number } | null {
  const f = item.follow;
  if (!f?.entity) return null;
  if (f.attribute) {
    // A live position (#216): no room, no `at`, and nobody to share a spot with.
    const pos = readPosition(hass?.states[f.entity]?.attributes?.[f.attribute]);
    const map = pointsTransform(f.points);
    if (!pos || !map) return null;
    const [x, y] = map(pos);
    return finite(x, y) ? { key: "", x, y } : null;
  }
  const state = hass?.states[f.entity]?.state;
  if (state === undefined || state === "") return null;
  const at = f.at ?? {};
  const exact = at[state] ?? Object.entries(at).find(([k]) => norm(k) === norm(state))?.[1];
  const area = exact
    ? undefined
    : (areas ?? []).find(
        (a) => a.points?.length >= 3 && ((a.name && norm(a.name) === norm(state)) || norm(a.id) === norm(state)),
      );
  const onFloor = (exact && Number.isFinite(exact.x) && Number.isFinite(exact.y)) || !!area;
  if (!onFloor) return null;
  // An exact position from the entity's attributes (FollowRoom.xy) wins over
  // the room's point, as long as the room is on this floor.
  if (f.xy) {
    const attrs = hass?.states[f.entity]?.attributes as Record<string, unknown> | undefined;
    const ax = Number(attrs?.[f.xy.x ?? "x"]);
    const ay = Number(attrs?.[f.xy.y ?? "y"]);
    if (attrs && attrs[f.xy.x ?? "x"] !== undefined && attrs[f.xy.y ?? "y"] !== undefined && Number.isFinite(ax) && Number.isFinite(ay))
      return { key: `xy:${item.id ?? f.entity}`, x: ax, y: ay };
  }
  if (exact) return { key: `at:${norm(state)}`, x: exact.x, y: exact.y };
  const p = areaLabelPoint(area!.points);
  return { key: `area:${area!.id}`, x: p.x, y: p.y };
}

/**
 * Position of every following device on a floor, keyed by the item. Devices
 * that land in the same room line up side by side around its point, in the
 * order the floor lists them; a device whose room is unknown maps to null.
 */
export function followPositions(
  items: readonly FloorItem[],
  areas: readonly Area[] | undefined,
  hass: Pick<RenderHass, "states"> | undefined,
): Map<FloorItem, { x: number; y: number } | null> {
  const out = new Map<FloorItem, { x: number; y: number } | null>();
  const groups = new Map<string, { item: FloorItem; x: number; y: number }[]>();
  for (const it of items) {
    if (!it.follow) continue;
    const t = followTarget(it, areas, hass);
    if (!t || !t.key) {
      // No room, or a live position: drawn where it is, not lined up.
      out.set(it, t ? { x: t.x, y: t.y } : null);
      continue;
    }
    const g = groups.get(t.key) ?? [];
    g.push({ item: it, x: t.x, y: t.y });
    groups.set(t.key, g);
  }
  for (const g of groups.values()) {
    // One gap per room: the first device's spacing, so mixed spacings still
    // line up evenly.
    const first = g[0].item.follow?.spacing;
    const gap = Number.isFinite(first) ? Number(first) : DEFAULT_FOLLOW_SPACING;
    g.forEach((m, i) => {
      out.set(m.item, { x: m.x + (i - (g.length - 1) / 2) * gap, y: m.y });
    });
  }
  return out;
}
