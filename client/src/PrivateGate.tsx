import { useEffect, useState, type FormEvent, type ReactNode } from "react";

export function PrivateGate({ children }: { children: ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [checking, setChecking] = useState(true);
  useEffect(() => { fetch("/api/session", { credentials: "include" }).then(r => setAuthenticated(r.ok)).catch(() => setAuthenticated(false)).finally(() => setChecking(false)); }, []);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function login(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ password }) });
      if (!response.ok) throw new Error("Incorrect password. Please try again.");
      setAuthenticated(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Login failed"); } finally { setBusy(false); }
  }
  if (checking) return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", background: "var(--bg)", color: "var(--dim)" }}>Checking private session…</main>;
  if (authenticated) return <>{children}</>;
  return <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "var(--bg)", color: "var(--text)" }}><form onSubmit={login} style={{ width: "100%", maxWidth: 380, padding: 28, border: "1px solid var(--border)", borderRadius: 20, background: "var(--surface)" }}><h1 style={{ fontSize: 24, fontWeight: 800, marginBottom: 8 }}>Private Trading Journal</h1><p style={{ color: "var(--dim)", marginBottom: 20 }}>Enter your private access password to continue.</p><input autoFocus type="password" required value={password} onChange={e => setPassword(e.target.value)} placeholder="Access password" style={{ width: "100%", padding: 12, borderRadius: 10, color: "var(--text)", background: "var(--surface-2)", border: "1px solid var(--border)" }} />{error && <p role="alert" style={{ color: "var(--loss)", marginTop: 10 }}>{error}</p>}<button disabled={busy} style={{ width: "100%", marginTop: 16, padding: 12, borderRadius: 10, background: "var(--accent)", color: "white", fontWeight: 700 }}>{busy ? "Signing in…" : "Unlock journal"}</button></form></main>;
}
