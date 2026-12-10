import { describe, expect, it } from "vitest";
import {
  argentinaNow,
  endOfMonth,
  generateDates,
  MAX_DUPLICATES,
  parseDuplicateDates,
  weekdayOf,
} from "../../src/lib/outing-dates";

// 10/12/2026 12:00 en Argentina.
const NOW = new Date("2026-12-10T12:00:00-03:00").getTime();
const parse = (dates: unknown, time: unknown = "21:00") =>
  parseDuplicateDates({ dates: JSON.stringify(dates), time, now: NOW });

describe("generar fechas", () => {
  it("todos los sábados de enero", () => {
    const r = generateDates({ from: "2027-01-01", to: "2027-01-31", weekdays: [6] });
    expect(r).toEqual({
      ok: true,
      dates: ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"],
    });
  });
  it("varios días de la semana, con los extremos incluidos", () => {
    const r = generateDates({ from: "2027-01-01", to: "2027-01-09", weekdays: [5, 6] });
    expect(r).toEqual({
      ok: true,
      dates: ["2027-01-01", "2027-01-02", "2027-01-08", "2027-01-09"],
    });
  });
  it("pide días, un rango válido y no más de un año", () => {
    expect(generateDates({ from: "2027-01-01", to: "2027-01-31", weekdays: [] }).ok).toBe(false);
    expect(generateDates({ from: "2027-02-01", to: "2027-01-31", weekdays: [6] }).ok).toBe(false);
    expect(generateDates({ from: "2027-02-30", to: "2027-03-31", weekdays: [6] }).ok).toBe(false);
    expect(generateDates({ from: "2027-01-01", to: "2028-06-01", weekdays: [6] }).ok).toBe(false);
  });
  it("hoy en Argentina, no en UTC", () => {
    // 01:30 UTC del 11/12 todavía es 10/12 en Argentina.
    expect(argentinaNow(Date.UTC(2026, 11, 11, 1, 30)).today).toBe("2026-12-10");
  });
  it("día de la semana y fin de mes", () => {
    expect(weekdayOf("2027-01-02")).toBe(6);
    expect(weekdayOf("2027-02-30")).toBeNull();
    expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
    expect(endOfMonth("2026-12-10")).toBe("2026-12-31");
  });
});

describe("validar fechas a duplicar", () => {
  it("devuelve instantes en hora de Argentina, ordenados", () => {
    expect(parse(["2027-01-09", "2027-01-02"])).toEqual({
      ok: true,
      startsAt: ["2027-01-02T21:00:00-03:00", "2027-01-09T21:00:00-03:00"],
    });
  });
  it("hoy más tarde vale; hoy más temprano no", () => {
    expect(parse(["2026-12-10"], "21:00").ok).toBe(true);
    expect(parse(["2026-12-10"], "11:00").ok).toBe(false);
    expect(parse(["2026-12-09"]).ok).toBe(false);
  });
  it("rechaza lista vacía, repetidas, inválidas y de más", () => {
    expect(parse([]).ok).toBe(false);
    expect(parse(["2027-01-02", "2027-01-02"]).ok).toBe(false);
    expect(parse(["2027-02-30"]).ok).toBe(false);
    expect(parse(["2027-01-02"], "25:00").ok).toBe(false);
    expect(parse(["2027-01-02"], "").ok).toBe(false);
    expect(parse([1]).ok).toBe(false);
    expect(parseDuplicateDates({ dates: "no es json", time: "21:00", now: NOW }).ok).toBe(false);
    const many = Array.from({ length: MAX_DUPLICATES + 1 }, (_, i) =>
      new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10),
    );
    expect(parse(many).ok).toBe(false);
    expect(parse(many.slice(0, MAX_DUPLICATES)).ok).toBe(true);
  });
});
