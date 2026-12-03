import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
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
  const [mode, setMode] = useState<"in" | "up">("up");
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
      const { error } = await supabase.auth.signUp({ ...parsed.data, options: { emailRedirectTo: `${window.location.origin}/app`, data: { adult_confirmed_at: new Date().toISOString() } } });
      if (error) setError(error.message);
      else setSent(true);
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
