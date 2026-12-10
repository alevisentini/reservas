import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

// Solo filas de proposal_photos: los archivos del bucket los maneja la Server Action.
const service = serviceClient();
const anon = anonClient();
let admin: SupabaseClient;
let stranger: SupabaseClient;

async function newProposal() {
  const { data, error } = await service.from("proposals").insert({ title: "Fotos" }).select("id").single();
  if (error) throw error;
  return data.id as string;
}

const pathFor = (proposalId: string) => `proposals/${proposalId}/${crypto.randomUUID()}.webp`;

async function photosOf(proposalId: string) {
  const { data } = await service
    .from("proposal_photos")
    .select("id, path, position")
    .eq("proposal_id", proposalId)
    .order("position");
  return data!;
}

async function coverOf(proposalId: string) {
  const { data } = await service.from("proposals").select("cover_photo_path").eq("id", proposalId).single();
  return data!.cover_photo_path as string | null;
}

beforeAll(async () => {
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: stranger } = await userClient({ admin: false }));
});

describe("add_proposal_photo", () => {
  it("la primera foto pasa a ser la portada; las siguientes van al final", async () => {
    const id = await newProposal();
    const [a, b] = [pathFor(id), pathFor(id)];
    expect((await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: a })).error).toBeNull();
    expect((await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: b })).error).toBeNull();
    expect(await coverOf(id)).toBe(a);
    expect((await photosOf(id)).map((p) => [p.path, p.position])).toEqual([
      [a, 0],
      [b, 1],
    ]);
  });

  it("concurrencia: 15 subidas a la vez dejan 12 fotos con posiciones distintas", async () => {
    const id = await newProposal();
    const results = await Promise.all(
      Array.from({ length: 15 }, () =>
        admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) }),
      ),
    );
    expect(results.filter((r) => r.error === null)).toHaveLength(12);
    expect(results.find((r) => r.error)?.error?.message).toMatch(/máximo/);
    const photos = await photosOf(id);
    expect(photos).toHaveLength(12);
    expect(new Set(photos.map((p) => p.position)).size).toBe(12);
  });

  it("no acepta una ruta de otra propuesta", async () => {
    const id = await newProposal();
    const other = await newProposal();
    const { error } = await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(other) });
    expect(error?.message).toMatch(/inválido/);
  });

  it("el público y un usuario no admin no pueden", async () => {
    const id = await newProposal();
    for (const client of [anon, stranger]) {
      const { error } = await client.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) });
      expect(error).not.toBeNull();
    }
    expect(await photosOf(id)).toHaveLength(0);
  });
});

describe("reorder_proposal_photos", () => {
  it("reordena todo en una sola operación", async () => {
    const id = await newProposal();
    for (let i = 0; i < 3; i++) await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) });
    const [a, b, c] = await photosOf(id);
    const { error } = await admin.rpc("reorder_proposal_photos", { p_proposal_id: id, p_ids: [c.id, a.id, b.id] });
    expect(error).toBeNull();
    expect((await photosOf(id)).map((p) => p.id)).toEqual([c.id, a.id, b.id]);
  });

  it("rechaza una lista que no coincide con la galería, sin cambiar nada", async () => {
    const id = await newProposal();
    for (let i = 0; i < 2; i++) await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) });
    const [a, b] = await photosOf(id);
    for (const ids of [[b.id], [b.id, b.id], [b.id, a.id, crypto.randomUUID()]]) {
      const { error } = await admin.rpc("reorder_proposal_photos", { p_proposal_id: id, p_ids: ids });
      expect(error?.message).toMatch(/cambiaron/);
    }
    expect((await photosOf(id)).map((p) => p.id)).toEqual([a.id, b.id]);
  });
});

describe("delete_proposal_photo", () => {
  it("si era la portada, la portada pasa a la primera que queda", async () => {
    const id = await newProposal();
    for (let i = 0; i < 2; i++) await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) });
    const [a, b] = await photosOf(id);
    const { data: path, error } = await admin.rpc("delete_proposal_photo", { p_photo_id: a.id });
    expect(error).toBeNull();
    expect(path).toBe(a.path);
    expect(await coverOf(id)).toBe(b.path);

    await admin.rpc("delete_proposal_photo", { p_photo_id: b.id });
    expect(await coverOf(id)).toBeNull();
  });

  it("si no era la portada, la portada no cambia", async () => {
    const id = await newProposal();
    for (let i = 0; i < 2; i++) await admin.rpc("add_proposal_photo", { p_proposal_id: id, p_path: pathFor(id) });
    const [a, b] = await photosOf(id);
    await admin.rpc("delete_proposal_photo", { p_photo_id: b.id });
    expect(await coverOf(id)).toBe(a.path);
  });
});
