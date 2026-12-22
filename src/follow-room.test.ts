import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOW_SPACING, followPositions, followTarget } from "./follow-room";
import type { Area, FloorItem, FloorplanCardConfig } from "./types";
import { validateYCoordinates } from "./config-coordinates";

const sq = (id: string, name: string, x: number, y: number): Area =>
  ({ id, name, points: [{ x, y }, { x: x + 100, y }, { x: x + 100, y: y + 100 }, { x, y: y + 100 }] }) as Area;
const areas = [sq("k", "Kitchen", 0, 0), sq("g", "Guest Room", 200, 0)];
const hass = (states: Record<string, string>) =>
  ({ states: Object.fromEntries(Object.entries(states).map(([k, v]) => [k, { state: v, attributes: {} }])) }) as never;
const person = (id: string, entity: string, extra: Partial<FloorItem["follow"]> = {}) =>
  ({ id, entity: `person.${id}`, x: 5, y: 5, follow: { entity, ...extra } }) as FloorItem;

describe("followTarget", () => {
  it("puts the device at the label point of the room the state names, ignoring case", () => {
    expect(followTarget(person("f", "sensor.f_area"), areas, hass({ "sensor.f_area": "guest room" }))).toEqual({ key: "area:g", x: 250, y: 50 });
  });
  it("an explicit position wins over the room", () => {
    const it = person("f", "sensor.f_area", { at: { Kitchen: { x: 10, y: 20 } } });
    expect(followTarget(it, areas, hass({ "sensor.f_area": "Kitchen" }))).toEqual({ key: "at:kitchen", x: 10, y: 20 });
  });
  it("a state that names no room, or no state, gives nothing", () => {
    const it = person("f", "sensor.f_area");
    expect(followTarget(it, areas, hass({ "sensor.f_area": "not_home" }))).toBeNull();
    expect(followTarget(it, areas, hass({}))).toBeNull();
  });
  it("matches an area by id too", () => {
    expect(followTarget(person("f", "sensor.f_area"), areas, hass({ "sensor.f_area": "k" }))?.key).toBe("area:k");
  });
});

describe("follow.xy (an exact position from the entity's attributes)", () => {
  const withAttrs = (state: string, attributes: Record<string, unknown>) =>
    ({ states: { "sensor.f_pos": { state, attributes } } }) as never;
  it("uses the attributes while the room is on this floor", () => {
    const it = person("f", "sensor.f_pos", { xy: { x: "cx", y: "cy" } });
    expect(followTarget(it, areas, withAttrs("Kitchen", { cx: 12.5, cy: 30 }))).toEqual({ key: "xy:f", x: 12.5, y: 30 });
  });
  it("falls back to the room's point when an attribute is missing", () => {
    const it = person("f", "sensor.f_pos", { xy: { x: "cx", y: "cy" } });
    expect(followTarget(it, areas, withAttrs("Kitchen", { cx: 12.5 }))).toEqual({ key: "area:k", x: 50, y: 50 });
  });
  it("stays hidden when the room is on another floor", () => {
    const it = person("f", "sensor.f_pos", { xy: { x: "cx", y: "cy" } });
    expect(followTarget(it, areas, withAttrs("Sigrid", { cx: 1, cy: 2 }))).toBeNull();
  });
  it("two devices with positions in one room are not spread", () => {
    const a = person("a", "sensor.f_pos", { xy: {} });
    const b = person("b", "sensor.f_pos", { xy: {} });
    const m = followPositions([a, b], areas, withAttrs("Kitchen", { x: 7, y: 8 }));
    expect(m.get(a)).toEqual({ x: 7, y: 8 });
    expect(m.get(b)).toEqual({ x: 7, y: 8 });
  });
});

describe("followPositions", () => {
  it("lines up devices that share a room, centred on its point", () => {
    const a = person("a", "sensor.a");
    const b = person("b", "sensor.b");
    const m = followPositions([a, b], areas, hass({ "sensor.a": "Kitchen", "sensor.b": "Kitchen" }));
    expect(m.get(a)).toEqual({ x: 50 - DEFAULT_FOLLOW_SPACING / 2, y: 50 });
    expect(m.get(b)).toEqual({ x: 50 + DEFAULT_FOLLOW_SPACING / 2, y: 50 });
  });
  it("maps a device with no room to null and leaves devices without follow out", () => {
    const a = person("a", "sensor.a");
    const plain = { id: "lamp", entity: "light.x", x: 1, y: 1 } as FloorItem;
    const m = followPositions([a, plain], areas, hass({ "sensor.a": "unknown" }));
    expect(m.get(a)).toBeNull();
    expect(m.has(plain)).toBe(false);
  });
});

describe("follow.at in YAML", () => {
  it("an unquoted y read as true by HA's YAML is reported, as for every other point", () => {
    const cfg = { type: "x", floors: [{ id: "g", name: "G", items: [{ id: "a", x: 1, y: 1, follow: { entity: "s", at: { Garage: { x: 1, true: 2 } } } }] }] };
    expect(() => validateYCoordinates(cfg as unknown as FloorplanCardConfig)).toThrow(/follow\.at\.Garage\.y/);
  });
});

describe("follow spacing", () => {
  it("a room uses one gap (the first device's), so mixed spacings line up evenly", () => {
    const a = person("a", "sensor.a", { spacing: 20 });
    const b = person("b", "sensor.b", { spacing: 100 });
    const c = person("c", "sensor.c");
    const m = followPositions([a, b, c], areas, hass({ "sensor.a": "Kitchen", "sensor.b": "Kitchen", "sensor.c": "Kitchen" }));
    expect(m.get(a)).toEqual({ x: 30, y: 50 });
    expect(m.get(b)).toEqual({ x: 50, y: 50 });
    expect(m.get(c)).toEqual({ x: 70, y: 50 });
  });
});
