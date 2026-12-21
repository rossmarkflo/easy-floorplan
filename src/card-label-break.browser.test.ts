/**
 * `labelBreak`: a label's parts (name, state, readings) on their own lines.
 *
 * The label hangs off a badge that is only a few pixels wide, so any wrapping
 * mode that wraps at spaces would also break a name like "House battery".
 * Measured in a real browser: exactly one line per part, and a label beside
 * the badge stays centred on the device's point.
 */
import { afterEach, describe, expect, it } from "vitest";
import "./floorplan-card";
import type { FloorplanCard } from "./floorplan-card";
import type { FloorItem, FloorplanCardConfig, LabelPosition } from "./types";

const hass = {
  states: {
    "sensor.battery": {
      entity_id: "sensor.battery",
      state: "23.8",
      attributes: { friendly_name: "House battery" },
    },
  },
  entities: {},
  formatEntityState: (st: { state: string }) => st.state,
} as unknown as FloorplanCard["hass"];

function device(id: string, extra: Partial<FloorItem>): FloorItem {
  return {
    id, kind: "sensor", entity: "sensor.battery", x: 500, y: 300,
    name: "House battery", showName: true, showState: true,
    ...extra,
  } as FloorItem;
}

async function mount(items: FloorItem[]) {
  const host = document.createElement("div");
  host.style.width = "1000px";
  host.style.height = "600px";
  document.body.appendChild(host);
  const card = document.createElement("easy-floorplan-card") as FloorplanCard;
  card.setConfig({
    type: "custom:easy-floorplan-card",
    width: 1000,
    height: 600,
    floors: [{
      id: "f1", name: "Floor 1", walls: [], openings: [], texts: [], furniture: [], trackers: [], areas: [],
      items,
    }],
  } as FloorplanCardConfig);
  card.hass = hass;
  host.appendChild(card);
  await card.updateComplete;
  return card.shadowRoot!;
}

const lineHeight = (el: HTMLElement) => {
  const lh = parseFloat(getComputedStyle(el).lineHeight);
  return Number.isFinite(lh) ? lh : parseFloat(getComputedStyle(el).fontSize) * 1.2;
};

describe("labelBreak", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  for (const labelPosition of ["below", "right"] as LabelPosition[]) {
    it(`${labelPosition}: one line per part, never inside the name`, async () => {
      const root = await mount([
        device("one", { labelPosition }),
        device("two", { labelPosition, labelBreak: true }),
      ]);
      const label = (id: string) => root.querySelector<HTMLElement>(`.item[data-id="${id}"] .label`)!;
      expect(label("one").textContent).toBe("House battery · 23.8");
      expect(label("two").textContent).toBe("House battery\n23.8");

      const one = label("one").getBoundingClientRect();
      const two = label("two").getBoundingClientRect();
      const lh = lineHeight(label("two"));
      // Two lines, not three: "House battery" stayed whole.
      expect(two.height).toBeGreaterThan(1.5 * lh);
      expect(two.height).toBeLessThan(2.5 * lh);
      expect(one.height).toBeLessThan(1.5 * lh);
      expect(getComputedStyle(label("two")).textAlign).toBe("center");
    });
  }

  it("right: still centred on the device's point", async () => {
    const root = await mount([device("two", { labelPosition: "right", labelBreak: true })]);
    const el = root.querySelector<HTMLElement>('.item[data-id="two"]')!;
    const plane = (el.offsetParent as HTMLElement).getBoundingClientRect();
    const ay = plane.top + (parseFloat(el.style.top) / 100) * plane.height;
    const l = el.querySelector(".label")!.getBoundingClientRect();
    expect(Math.abs((l.top + l.bottom) / 2 - ay)).toBeLessThan(2);
  });
});
