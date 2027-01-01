"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBrowserSupabase, supabaseConfigured } from "@/lib/supabase/browser";

export default function AuthCallbackPage() {
  const router = useRouter();
  const [message, setMessage] = useState(() => supabaseConfigured() ? "Potrjujem prijavo …" : "Supabase ni nastavljen.");
  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setMessage(`Prijava ni uspela: ${error.message}`);
      else if (data.session) { setMessage("Prijava je uspela. Preusmerjam …"); window.setTimeout(() => router.push("/"), 700); }
      else setMessage("Seje ni bilo mogoče potrditi. Poskusi znova z novo povezavo.");
    });
  }, [router]);
  return <main className="shell"><section className="card stack"><h1>Supershop</h1><p>{message}</p><Link href="/">Nazaj na seznam</Link></section></main>;
}
