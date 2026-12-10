"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "../actions";

export function LoginForm({ initialError }: { initialError?: string }) {
  const initial: LoginState = { error: initialError ?? null };
  const [state, action, pending] = useActionState(signIn, initial);
  const error = state.error;

  return (
    <form action={action} className="grid gap-4">
      <div className="grid gap-1">
        <label htmlFor="email" className="font-titulo text-[14px] tracking-wide text-azul">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          className="min-h-11 rounded-lg border-2 border-linea bg-white px-3 text-base"
        />
      </div>
      <div className="grid gap-1">
        <label htmlFor="password" className="font-titulo text-[14px] tracking-wide text-azul">
          Contraseña
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          maxLength={200}
          className="min-h-11 rounded-lg border-2 border-linea bg-white px-3 text-base"
        />
      </div>

      {error ? (
        <p role="alert" className="rounded-lg bg-rojo/10 px-3 py-2 text-[15px] font-medium text-rojo-osc">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={pending}
        className="min-h-11 rounded-full bg-rojo px-5 font-titulo text-[15px] tracking-wide text-crema disabled:opacity-60"
      >
        {pending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
