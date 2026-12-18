import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { HydrationMark } from "@/components/HydrationMark";
import { requireAdmin } from "@/lib/auth";
import {
  DEFAULT_CANCELLATION_POLICY,
  PROPOSAL_FIELDS,
  type ProposalInput,
} from "@/lib/proposals";
import { AdminShell } from "../../AdminShell";
import { ProposalForm } from "../ProposalForm";

export const metadata: Metadata = {
  title: "Nueva propuesta · Panel · CHIMITUR",
  robots: { index: false, follow: false },
};

const EMPTY = {
  ...(Object.fromEntries(PROPOSAL_FIELDS.map((f) => [f, ""])) as ProposalInput),
  cancellation_policy: DEFAULT_CANCELLATION_POLICY,
};

export default function NewProposalPage() {
  return (
    <AdminShell active="proposals">
      <Link href="/admin/propuestas" className="mb-2 inline-flex min-h-11 items-center text-azul underline">
        ← Volver a propuestas
      </Link>
      <h1 className="mb-4 font-titulo text-2xl text-azul">Nueva propuesta</h1>
      <Suspense fallback={<p className="text-gris">Cargando…</p>}>
        <AdminOnlyForm />
        <HydrationMark />
      </Suspense>
    </AdminShell>
  );
}

async function AdminOnlyForm() {
  await requireAdmin();
  return <ProposalForm id={null} initial={EMPTY} initialManualFreeApproval={false} />;
}
