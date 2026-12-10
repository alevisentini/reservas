import { describe, expect, it } from "vitest";
import { detectImageType, movePhotoOrder } from "../../src/lib/photos";

const bytes = (...values: (number | string)[]) =>
  new Uint8Array(
    values.flatMap((v) => (typeof v === "string" ? [...v].map((c) => c.charCodeAt(0)) : [v])),
  );

describe("tipo real de imagen", () => {
  it("reconoce WebP, JPEG y PNG por sus primeros bytes", () => {
    expect(detectImageType(bytes("RIFF", 0, 0, 0, 0, "WEBP", "VP8 "))).toBe("image/webp");
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("image/jpeg");
    expect(detectImageType(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("image/png");
  });

  it("rechaza otros formatos aunque se llamen .jpg", () => {
    expect(detectImageType(bytes("%PDF-1.7"))).toBeNull();
    expect(detectImageType(bytes("GIF89a"))).toBeNull();
    expect(detectImageType(bytes("<svg xmlns"))).toBeNull();
    expect(detectImageType(bytes("RIFF", 0, 0, 0, 0, "WAVE"))).toBeNull();
    expect(detectImageType(new Uint8Array())).toBeNull();
  });
});

describe("mover fotos", () => {
  const ids = ["a", "b", "c"];

  it("mueve una foto antes o después", () => {
    expect(movePhotoOrder(ids, "b", "before")).toEqual(["b", "a", "c"]);
    expect(movePhotoOrder(ids, "b", "after")).toEqual(["a", "c", "b"]);
  });

  it("no mueve fuera de los extremos ni ids desconocidos", () => {
    expect(movePhotoOrder(ids, "a", "before")).toBeNull();
    expect(movePhotoOrder(ids, "c", "after")).toBeNull();
    expect(movePhotoOrder(ids, "z", "after")).toBeNull();
  });

  it("no modifica la lista original", () => {
    movePhotoOrder(ids, "b", "before");
    expect(ids).toEqual(["a", "b", "c"]);
  });
});
