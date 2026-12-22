import { describe, expect, it } from "vitest";
import { DEFAULT_FOLLOW_SPACING, followPositions, followTarget, pointsTransform, readPosition } from "./follow-room";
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

describe("follow a live position (#216)", () => {
  const vac = (attrs: Record<string, unknown>) =>
    ({ states: { "camera.map": { state: "idle", attributes: attrs } } }) as never;
  // A robot map in millimetres with y counting up; the plan counts y down at 0.05 units per mm.
  const points = [
    { from: [0, 0], to: [100, 400] },
    { from: [1000, 0], to: [150, 400] },
    { from: [0, 1000], to: [100, 350] },
  ] as never;
  const robot = (extra = {}) =>
    ({ id: "v", entity: "vacuum.v", x: 0, y: 0, follow: { entity: "camera.map", attribute: "vacuum_position", points, ...extra } }) as unknown as FloorItem;

  it("reads {x, y}, [x, y] and text with two numbers", () => {
    expect(readPosition({ x: 1, y: 2, a: 8 })).toEqual([1, 2]);
    expect(readPosition([3, 4])).toEqual([3, 4]);
    expect(readPosition("(6607, -7730, a = 8)")).toEqual([6607, -7730]);
    expect(readPosition("docked")).toBeNull();
    expect(readPosition({ x: "1", y: 2 })).toBeNull();
    expect(readPosition(undefined)).toBeNull();
  });

  it("three points map a mirrored axis", () => {
    const t = followTarget(robot(), areas, vac({ vacuum_position: { x: 2000, y: 2000 } }));
    expect(t).toEqual({ key: "", x: 200, y: 300 });
  });

  it("two points give scale, rotation and offset", () => {
    // A quarter turn: from-x runs along the plan's y.
    const m = pointsTransform([{ from: [0, 0], to: [10, 10] }, { from: [10, 0], to: [10, 30] }])!;
    expect(m([10, 0])).toEqual([10, 30]);
    const [x, y] = m([0, 10]);
    expect(x).toBeCloseTo(-10);
    expect(y).toBeCloseTo(10);
  });

  it("too few, repeated or broken points place nothing", () => {
    expect(pointsTransform(undefined)).toBeNull();
    expect(pointsTransform([{ from: [0, 0], to: [1, 1] }])).toBeNull();
    expect(pointsTransform([{ from: [0, 0], to: [1, 1] }, { from: [0, 0], to: [5, 5] }])).toBeNull();
    expect(pointsTransform([{ from: [0, 0], to: [1, 1] }, { from: ["a", 0], to: [5, 5] }] as never)).toBeNull();
  });

  it("three points on one line fall back to the first two", () => {
    const m = pointsTransform([{ from: [0, 0], to: [0, 0] }, { from: [1, 0], to: [2, 0] }, { from: [2, 0], to: [4, 0] }])!;
    const [x, y] = m([0, 1]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(2);
  });

  it("no position, or no usable points, hides the device", () => {
    expect(followTarget(robot(), areas, vac({}))).toBeNull();
    expect(followTarget(robot({ points: [] }), areas, vac({ vacuum_position: [1, 2] }))).toBeNull();
  });

  it("ignores rooms and at, and is not lined up with others", () => {
    const a = robot({ at: { idle: { x: 1, y: 1 } } });
    const b = { ...robot(), id: "w" } as FloorItem;
    const m = followPositions([a, b], areas, vac({ vacuum_position: [0, 0] }));
    expect(m.get(a)).toEqual({ x: 100, y: 400 });
    expect(m.get(b)).toEqual({ x: 100, y: 400 });
  });
});
