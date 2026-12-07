import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RESEND_COOLDOWN_SECONDS } from "@/lib/auth-callback";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { mode?: "in" | "up" } =>
    search["mode"] === "in" || search["mode"] === "up" ? { mode: search["mode"] } : {},
  head: () => ({
    meta: [
      { title: "Entrar — VenusApp" },
      { name: "description", content: "Crea tu cuenta o inicia sesión en VenusApp." },
      { property: "og:title", content: "Entrar — VenusApp" },
      { property: "og:description", content: "Crea tu cuenta o inicia sesión en VenusApp." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const schema = z.object({
  email: z.string().trim().email("Correo no válido").max(255),
  password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(72),
});

function AuthPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [mode, setMode] = useState<"in" | "up">(search.mode ?? "up");
  const [cooldown, setCooldown] = useState(0);
  const [resendMsg, setResendMsg] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const callbackUrl = () => `${window.location.origin}/auth/callback`;

  async function resend() {
    if (cooldown > 0 || busy) return;
    setResendMsg("");
    setBusy(true);
    // resend() only re-sends the confirmation for the existing pending account; it never creates one.
    const { error } = await supabase.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: callbackUrl() } });
    setBusy(false);
    setCooldown(RESEND_COOLDOWN_SECONDS);
    setResendMsg(error ? (error.status === 429 ? "Has pedido demasiados correos. Espera unos minutos e inténtalo de nuevo." : "No pudimos reenviar el correo. Inténtalo más tarde.") : "Te enviamos un nuevo enlace. Revisa también la carpeta de spam.");
  }

  function backToSignIn() {
    setSent(false);
    setResendMsg("");
    setPassword("");
    setMode("in");
  }
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adult, setAdult] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Datos no válidos");
    setBusy(true);
    if (mode === "up") {
      const { error } = await supabase.auth.signUp({ ...parsed.data, options: { emailRedirectTo: callbackUrl(), data: { adult_confirmed_at: new Date().toISOString() } } });
      if (error) setError(error.status === 429 ? "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." : "No pudimos crear la cuenta. Revisa tus datos e inténtalo de nuevo.");
      else {
        setSent(true);
        setCooldown(RESEND_COOLDOWN_SECONDS);
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      if (error) setError(error.message.includes("confirm") ? "Primero confirma tu correo con el enlace que te enviamos." : "Correo o contraseña incorrectos.");
      else navigate({ to: "/app" });
    }
    setBusy(false);
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 font-sans">
      <div className="w-full max-w-sm rounded-3xl bg-card p-8 shadow-xl">
        <h1 className="bg-brand bg-clip-text text-center font-display text-4xl font-extrabold text-transparent">VenusApp</h1>
        {sent ? (
          <div className="mt-6 text-center">
            <p className="font-semibold">Revisa tu correo</p>
            <p className="mt-2 text-sm text-muted-foreground">Te enviamos un enlace a {email}. Ábrelo para verificar tu cuenta y continuar con tu perfil.</p>
            <Button type="button" onClick={backToSignIn} className="mt-6 w-full rounded-full bg-brand">Ya confirmé, iniciar sesión</Button>
            <Button type="button" variant="outline" onClick={resend} disabled={busy || cooldown > 0} className="mt-3 w-full rounded-full">
              {cooldown > 0 ? `Reenviar correo (${cooldown} s)` : "Reenviar correo de verificación"}
            </Button>
            {resendMsg && <p className="mt-3 text-sm text-muted-foreground" role="status">{resendMsg}</p>}
          </div>
        ) : mode === "up" && !adult ? (
          <div className="mt-6 space-y-4 text-center">
            <p className="text-sm text-muted-foreground">VenusApp es solo para personas mayores de edad.</p>
            <Button type="button" onClick={() => setAdult(true)} className="w-full rounded-full bg-brand">Soy mayor de 18 años</Button>
            <button type="button" onClick={() => setMode("in")} className="w-full text-sm text-primary">¿Ya tienes cuenta? Inicia sesión</button>
          </div>
        ) : (
          <form noValidate onSubmit={submit} className="mt-6 space-y-4">
            <p className="text-center text-sm text-muted-foreground">{mode === "up" ? "Crea tu cuenta" : "Inicia sesión"}</p>
            <div className="space-y-1.5">
              <Label htmlFor="email">Correo</Label>
              <Input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Contraseña</Label>
              <Input id="password" type="password" autoComplete={mode === "up" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy} className="w-full rounded-full bg-brand">{mode === "up" ? "Crear cuenta" : "Entrar"}</Button>
            <button type="button" onClick={() => setMode(mode === "up" ? "in" : "up")} className="w-full text-sm text-primary">
              {mode === "up" ? "¿Ya tienes cuenta? Inicia sesión" : "¿No tienes cuenta? Regístrate"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
