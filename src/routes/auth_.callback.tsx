import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { parseCallbackUrl } from "@/lib/auth-callback";

export const Route = createFileRoute("/auth_/callback")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Confirmando tu correo — VenusApp" },
      { name: "description", content: "Confirmación de correo de VenusApp." },
      { property: "og:title", content: "Confirmando tu correo — VenusApp" },
      { property: "og:description", content: "Confirmación de correo de VenusApp." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthCallback,
});

type State = "loading" | "otherDevice" | "expired" | "error";

function AuthCallback() {
  const navigate = useNavigate();
  const [state, setState] = useState<State>("loading");

  useEffect(() => {
    let cancelled = false;
    async function run() {
      const parsed = parseCallbackUrl(window.location.search, window.location.hash);
      if (parsed.kind === "error") {
        setState(parsed.reason === "expired" ? "expired" : "error");
        return;
      }
      if (parsed.kind === "code") {
        const { error } = await supabase.auth.exchangeCodeForSession(parsed.code);
        // Without the code verifier (link opened in another browser) the exchange fails,
        // but the email is usually confirmed already: ask the user to sign in.
        if (error) {
          const { data } = await supabase.auth.getSession();
          if (!data.session) {
            if (!cancelled) setState("otherDevice");
            return;
          }
        }
      }
      // Validate the session with the auth server before opening /app.
      const { data } = await supabase.auth.getUser();
      if (cancelled) return;
      if (data.user) navigate({ to: "/app", replace: true });
      else setState(parsed.kind === "none" ? "error" : "otherDevice");
    }
    run().catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  const content: Record<Exclude<State, "loading">, { title: string; text: string }> = {
    otherDevice: {
      title: "Correo confirmado",
      text: "Parece que abriste el enlace en otro navegador o dispositivo. Inicia sesión con tu correo y contraseña para continuar.",
    },
    expired: {
      title: "El enlace ya no es válido",
      text: "El enlace caducó o ya se usó. Si ya confirmaste tu correo, inicia sesión. Si no, entra y pide un nuevo correo de verificación.",
    },
    error: {
      title: "No pudimos confirmar tu correo",
      text: "Algo salió mal al abrir el enlace. Intenta iniciar sesión; si tu correo aún no está confirmado, podrás pedir un nuevo enlace.",
    },
  };

  return (
    <main className="grid min-h-screen place-items-center px-4 font-sans">
      <div className="w-full max-w-sm rounded-3xl bg-card p-8 text-center shadow-xl">
        <h1 className="bg-brand bg-clip-text font-display text-4xl font-extrabold text-transparent">VenusApp</h1>
        {state === "loading" ? (
          <p className="mt-6 text-sm text-muted-foreground" role="status">Confirmando tu correo…</p>
        ) : (
          <div className="mt-6 space-y-4">
            <p className="font-semibold">{content[state].title}</p>
            <p className="text-sm text-muted-foreground">{content[state].text}</p>
            <Button asChild className="w-full rounded-full bg-brand">
              <Link to="/auth" search={{ mode: "in" }}>Iniciar sesión</Link>
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
