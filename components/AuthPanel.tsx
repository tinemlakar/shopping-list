"use client";
import { useEffect, useState } from "react";
import { getBrowserSupabase, supabaseConfigured } from "@/lib/supabase/browser";

export function AuthPanel() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const configured = supabaseConfigured();

  useEffect(() => {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    supabase.auth.getUser().then(({ data }) => setUserEmail(data.user?.email ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setUserEmail(session?.user.email ?? null));
    return () => data.subscription.unsubscribe();
  }, []);

  async function sendMagicLink(event: React.FormEvent) {
    event.preventDefault();
    const supabase = getBrowserSupabase();
    if (!supabase || !email.trim()) return;
    setMessage("Pošiljam povezavo …");
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${siteUrl}/auth/callback` },
    });
    setMessage(error ? `Napaka: ${error.message}` : "Povezava za prijavo je poslana. Preveri e-pošto.");
  }

  if (!configured) {
    return (
      <div className="notice">
        <strong>Supabase še ni povezan.</strong>
        <p className="small">Aplikacija deluje lokalno v tej napravi. Za prijavo z e-poštno povezavo in skupno sinhronizacijo ustvari Supabase projekt, zaženi migracijo in nastavi okoljske spremenljivke iz <code>.env.example</code>.</p>
      </div>
    );
  }
  if (userEmail) {
    return (
      <div className="notice success row space-between">
        <span>Prijavljen kot <strong>{userEmail}</strong>.</span>
        <button className="btn small" onClick={() => getBrowserSupabase()?.auth.signOut()}>Odjava</button>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={sendMagicLink}>
      <label className="label">E-pošta za prijavo brez gesla
        <input className="input" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="ime@primer.si" required />
      </label>
      <button className="btn primary" type="submit">Pošlji povezavo za prijavo</button>
      {message && <p className="small muted" role="status">{message}</p>}
    </form>
  );
}
