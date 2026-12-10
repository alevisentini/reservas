import { beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { anonClient, serviceClient, userClient } from "./helpers";

const service = serviceClient();
const anon = anonClient();
let admin: SupabaseClient;
let stranger: SupabaseClient;

// PNG 1x1
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const folder = `tests/${crypto.randomUUID()}`;

async function exists(path: string) {
  const { data } = await service.storage.from("photos").list(folder);
  return (data ?? []).some((o) => `${folder}/${o.name}` === path);
}

beforeAll(async () => {
  ({ client: admin } = await userClient({ admin: true }));
  ({ client: stranger } = await userClient({ admin: false }));
});

describe("bucket de fotos", () => {
  it("el admin sube y borra (el borrado saca el archivo)", async () => {
    const path = `${folder}/admin.png`;
    const { error: upErr } = await admin.storage
      .from("photos")
      .upload(path, png, { contentType: "image/png" });
    expect(upErr).toBeNull();
    expect(await exists(path)).toBe(true);

    const { data, error } = await admin.storage.from("photos").remove([path]);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(await exists(path)).toBe(false);
  });

  it("el público ve la foto por URL pública pero no puede listar el bucket", async () => {
    const path = `${folder}/publica.png`;
    await service.storage.from("photos").upload(path, png, { contentType: "image/png" });
    const url = anon.storage.from("photos").getPublicUrl(path).data.publicUrl;
    expect((await fetch(url)).status).toBe(200);

    const { data } = await anon.storage.from("photos").list(folder);
    expect(data ?? []).toHaveLength(0);
  });

  it("ni el público ni un usuario no admin pueden subir o borrar", async () => {
    const path = `${folder}/protegida.png`;
    await service.storage.from("photos").upload(path, png, { contentType: "image/png" });

    for (const client of [anon, stranger]) {
      const { error } = await client.storage
        .from("photos")
        .upload(`${folder}/intruso-${crypto.randomUUID()}.png`, png, { contentType: "image/png" });
      expect(error).not.toBeNull();
      await client.storage.from("photos").remove([path]);
      expect(await exists(path)).toBe(true);
    }
  });
});
