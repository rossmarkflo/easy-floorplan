/**
 * Devices that follow a room (FloorItem.follow), in the real card: the badge
 * sits in the room the sensor names, moves when it changes, and is not drawn
 * while the sensor names no room. Placement maths is in follow-room.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import "./floorplan-card";
import type { FloorplanCard } from "./floorplan-card";
import type { FloorplanCardConfig } from "./types";

let seq = 0;
const sq = (id: string, name: string, x: number) => ({
  id, name, points: [{ x, y: 0 }, { x: x + 100, y: 0 }, { x: x + 100, y: 100 }, { x, y: 100 }],
});

function config(): FloorplanCardConfig {
  const n = seq++;
  return {
    type: "custom:easy-floorplan-card", width: 400, height: 200,
    floors: [{
      id: `g-${n}`, name: "Ground", walls: [], openings: [], texts: [], furniture: [], trackers: [],
      areas: [sq("k", "Kitchen", 0), sq("g", "Guest Room", 200)],
      items: [{ id: "flo", entity: "person.flo", x: 390, y: 190, follow: { entity: "sensor.flo_area" } }],
    }],
  } as unknown as FloorplanCardConfig;
}

const hass = (room: string) => ({
  states: {
    "person.flo": { entity_id: "person.flo", state: "home", attributes: { friendly_name: "Flo" } },
    "sensor.flo_area": { entity_id: "sensor.flo_area", state: room, attributes: {} },
  },
  entities: {},
  callService: () => undefined,
  formatEntityState: (st: { state: string }) => st.state,
}) as unknown as FloorplanCard["hass"];

afterEach(() => {
  document.body.innerHTML = "";
});

describe("follow a room", () => {
  it("sits in the named room, moves with the sensor, and hides when no room is named", async () => {
    const card = document.createElement("easy-floorplan-card") as FloorplanCard;
    card.setConfig(config());
    card.hass = hass("Kitchen");
    document.body.append(card);
    await card.updateComplete;
    const item = () => card.shadowRoot!.querySelector<HTMLElement>(".item.following");
    // Kitchen's label point is (50, 50) of a 400 × 200 plan: 12.5 %, 25 %.
    expect(parseFloat(item()!.style.left)).toBeCloseTo(12.5, 0);
    expect(parseFloat(item()!.style.top)).toBeCloseTo(25, 0);
    card.hass = hass("Guest Room");
    await card.updateComplete;
    expect(parseFloat(item()!.style.left)).toBeCloseTo(62.5, 0);
    card.hass = hass("unknown");
    await card.updateComplete;
    expect(item()).toBeNull();
  });
});

describe("follow a live position (#216)", () => {
  const vacHass = (pos: unknown) => ({
    states: {
      "vacuum.robo": { entity_id: "vacuum.robo", state: "cleaning", attributes: { friendly_name: "Robo" } },
      "camera.robo_map": { entity_id: "camera.robo_map", state: "idle", attributes: pos === undefined ? {} : { vacuum_position: pos } },
    },
    entities: {},
    callService: () => undefined,
    formatEntityState: (st: { state: string }) => st.state,
  }) as unknown as FloorplanCard["hass"];

  it("sits where the mapped coordinates put it, glides with them, and hides without them", async () => {
    const cfg = config();
    // Millimetres with y up → a 400 × 200 plan with y down, 0.1 units per mm.
    cfg.floors![0].items = [{
      id: "robo", entity: "vacuum.robo", x: 390, y: 190,
      follow: {
        entity: "camera.robo_map", attribute: "vacuum_position",
        points: [{ from: [0, 0], to: [0, 200] }, { from: [1000, 0], to: [100, 200] }, { from: [0, 1000], to: [0, 100] }],
      },
    }] as never;
    const card = document.createElement("easy-floorplan-card") as FloorplanCard;
    card.setConfig(cfg);
    card.hass = vacHass({ x: 1000, y: 1000, a: 90 });
    document.body.append(card);
    await card.updateComplete;
    const item = () => card.shadowRoot!.querySelector<HTMLElement>(".item.following");
    // (1000, 1000) mm → (100, 100): 25 %, 50 %.
    expect(parseFloat(item()!.style.left)).toBeCloseTo(25, 0);
    expect(parseFloat(item()!.style.top)).toBeCloseTo(50, 0);
    card.hass = vacHass({ x: 3000, y: 500, a: 90 });
    await card.updateComplete;
    // (3000, 500) mm → (300, 150): 75 %, 75 %.
    expect(parseFloat(item()!.style.left)).toBeCloseTo(75, 0);
    expect(parseFloat(item()!.style.top)).toBeCloseTo(75, 0);
    card.hass = vacHass(undefined);
    await card.updateComplete;
    expect(item()).toBeNull();
  });
});
