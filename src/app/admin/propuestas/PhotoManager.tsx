"use client";

import { useRef, useState, useTransition } from "react";
import { compressImage } from "@/lib/compress-image";
import { MAX_PHOTOS_PER_PROPOSAL } from "@/lib/photos";
import {
  deleteProposalPhoto,
  moveProposalPhoto,
  setCoverPhoto,
  uploadProposalPhoto,
  type PhotoResult,
} from "./photo-actions";

export type ManagedPhoto = { id: string; url: string; isCover: boolean };

const smallBtn =
  "min-h-11 min-w-11 rounded-[10px] border-2 border-azul bg-white px-2.5 font-titulo text-[13px] text-azul disabled:opacity-40";

export function PhotoManager({
  proposalId,
  photos,
}: {
  proposalId: string;
  photos: ManagedPhoto[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = pending || progress !== null;
  const room = MAX_PHOTOS_PER_PROPOSAL - photos.length;

  const run = (task: () => Promise<PhotoResult>) => {
    setError(null);
    startTransition(async () => {
      const result = await task();
      if (result.error) setError(result.error);
    });
  };

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError(null);
    const list = [...files].slice(0, room);
    const skipped = files.length - list.length;
    const failures: string[] = [];

    for (const [i, file] of list.entries()) {
      setProgress(`Subiendo ${i + 1} de ${list.length}…`);
      let blob: Blob;
      try {
        blob = await compressImage(file);
      } catch {
        failures.push(`${file.name}: no pudimos leer la imagen.`);
        continue;
      }
      const fd = new FormData();
      fd.append("proposalId", proposalId);
      fd.append("photo", blob, "foto");
      try {
        const result = await uploadProposalPhoto(fd);
        if (result.error) failures.push(`${file.name}: ${result.error}`);
      } catch {
        failures.push(`${file.name}: no pudimos subirla. Revisá la conexión.`);
      }
    }

    setProgress(null);
    if (inputRef.current) inputRef.current.value = "";
    if (skipped > 0) failures.push(`No se subieron ${skipped}: el máximo es ${MAX_PHOTOS_PER_PROPOSAL} fotos.`);
    if (failures.length) setError(failures.join("\n"));
  }

  return (
    <div className="grid gap-3">
      <p className="text-[15px] text-gris">
        La portada aparece en la tarjeta de la cartelera. Sin fotos, se usa la ilustración del
        puente. Hasta {MAX_PHOTOS_PER_PROPOSAL} fotos.
      </p>

      {photos.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p, i) => (
            <li
              key={p.id}
              className={
                "grid gap-2 rounded-[14px] border-2 bg-white p-2 " +
                (p.isCover ? "border-azul" : "border-linea")
              }
            >
              <div className="relative aspect-[4/3] overflow-hidden rounded-[9px] bg-linea">
                {/* eslint-disable-next-line @next/next/no-img-element -- vista previa en el panel */}
                <img src={p.url} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" />
                {p.isCover ? (
                  <span className="absolute top-1.5 left-1.5 rounded-full bg-oro px-2.5 py-0.5 text-[14px] font-semibold text-azul">
                    Portada
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  className={smallBtn}
                  disabled={busy || i === 0}
                  onClick={() => run(() => moveProposalPhoto(p.id, "before"))}
                  aria-label={`Mover la foto ${i + 1} antes`}
                >
                  ←
                </button>
                <button
                  type="button"
                  className={smallBtn}
                  disabled={busy || i === photos.length - 1}
                  onClick={() => run(() => moveProposalPhoto(p.id, "after"))}
                  aria-label={`Mover la foto ${i + 1} después`}
                >
                  →
                </button>
                {!p.isCover ? (
                  <button
                    type="button"
                    className={smallBtn}
                    disabled={busy}
                    onClick={() => run(() => setCoverPhoto(p.id))}
                  >
                    Portada
                  </button>
                ) : null}
                <button
                  type="button"
                  className="min-h-11 rounded-[10px] border-2 border-rojo bg-white px-2.5 font-titulo text-[13px] text-rojo-osc disabled:opacity-40"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm(`¿Borrar la foto ${i + 1}?`)) {
                      run(() => deleteProposalPhoto(p.id));
                    }
                  }}
                >
                  Borrar
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {room > 0 ? (
        <label
          className={
            "flex min-h-11 cursor-pointer items-center justify-center rounded-xl border-[2.5px] border-dashed border-azul bg-white px-4 py-3 font-titulo text-[14px] text-azul " +
            (busy ? "pointer-events-none opacity-55" : "")
          }
        >
          {progress ?? (photos.length ? "+ Agregar fotos" : "+ Subir fotos")}
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={busy}
            onChange={(e) => onFiles(e.currentTarget.files)}
          />
        </label>
      ) : (
        <p className="text-[15px] text-gris">Llegaste al máximo de fotos.</p>
      )}

      {error ? (
        <p role="alert" className="whitespace-pre-line rounded-xl bg-[#FBE0DC] px-4 py-3 text-[15px] text-rojo-osc">
          {error}
        </p>
      ) : null}
    </div>
  );
}
