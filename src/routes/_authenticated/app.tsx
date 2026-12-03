import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { decide, getCandidates, getMatches, getMyProfile, type Profile } from "@/lib/venus";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "Descubrir — VenusApp" },
      { name: "description", content: "Desliza perfiles y encuentra tus matches en VenusApp." },
      { property: "og:title", content: "Descubrir — VenusApp" },
      { property: "og:description", content: "Desliza perfiles y encuentra tus matches en VenusApp." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AppPage,
});

function AppPage() {
  const { user } = Route.useRouteContext();
  const me = useQuery({ queryKey: ["me", user.id], queryFn: () => getMyProfile(user.id) });
  if (me.isPending) return <Center>Cargando…</Center>;
  if (me.isError) return <Center>No se pudo cargar tu perfil.</Center>;
  return me.data ? <Swipe userId={user.id} /> : <Onboarding userId={user.id} />;
}

function Center({ children }: { children: React.ReactNode }) {
  return <main className="grid min-h-screen place-items-center font-sans text-muted-foreground">{children}</main>;
}

const onboardingSchema = z.object({
  name: z.string().trim().min(1, "Escribe tu nombre").max(60),
  age: z.coerce.number().int().min(18, "Debes ser mayor de 18 años").max(99, "Edad no válida"),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, "Número de teléfono no válido"),
  bio: z.string().trim().max(300),
});

function getLocation() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("no-geo"));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000 });
  });
}

function Onboarding({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ name: "", age: "", phone: "", bio: "" });
  const [photo, setPhoto] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const parsed = onboardingSchema.safeParse(form);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Datos no válidos");
    if (!photo) return setError("Sube una foto de perfil");
    if (!photo.type.startsWith("image/") || photo.size > 5 * 1024 * 1024) return setError("La foto debe ser una imagen de hasta 5 MB");
    if (!consent) return setError("Debes aceptar compartir tu ubicación");
    setBusy(true);
    try {
      let pos: GeolocationPosition;
      try { pos = await getLocation(); } catch { throw new Error("No pudimos obtener tu ubicación. Permite el acceso en tu navegador e inténtalo de nuevo."); }
      const ext = photo.name.split(".").pop() ?? "jpg";
      const path = `${userId}/avatar-${Date.now()}.${ext}`;
      const up = await supabase.storage.from("avatars").upload(path, photo, { upsert: true });
      if (up.error) throw new Error("No se pudo subir la foto.");
      const p = await supabase.from("profiles").insert({ id: userId, name: parsed.data.name, age: parsed.data.age, bio: parsed.data.bio, photo_path: path });
      if (p.error) throw new Error("No se pudo guardar tu perfil.");
      const pi = await supabase.from("private_info").upsert({ user_id: userId, phone: parsed.data.phone, latitude: pos.coords.latitude, longitude: pos.coords.longitude, location_consent: true });
      if (pi.error) throw new Error("No se pudieron guardar tus datos privados.");
      await qc.invalidateQueries({ queryKey: ["me", userId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Algo salió mal");
    }
    setBusy(false);
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <main className="mx-auto max-w-lg px-4 py-10 font-sans">
      <h1 className="bg-brand bg-clip-text font-display text-4xl font-extrabold text-transparent">Crea tu perfil</h1>
      <p className="mt-1 text-muted-foreground">Solo unos datos básicos para empezar.</p>
      <form onSubmit={submit} className="mt-6 space-y-4 rounded-3xl bg-card p-6 shadow-xl">
        <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
          <div className="space-y-1.5"><Label htmlFor="name">Nombre</Label><Input id="name" value={form.name} onChange={set("name")} /></div>
          <div className="space-y-1.5"><Label htmlFor="age">Edad</Label><Input id="age" type="number" min={18} max={99} value={form.age} onChange={set("age")} /></div>
        </div>
        <div className="space-y-1.5"><Label htmlFor="phone">Teléfono</Label><Input id="phone" type="tel" placeholder="+54 9 11 1234 5678" value={form.phone} onChange={set("phone")} /></div>
        <div className="space-y-1.5">
          <Label htmlFor="photo">Foto de perfil</Label>
          <Input id="photo" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
          {photo && <img src={URL.createObjectURL(photo)} alt="Vista previa" className="mt-2 size-24 rounded-2xl object-cover" />}
        </div>
        <div className="space-y-1.5"><Label htmlFor="bio">Sobre ti (opcional)</Label><Textarea id="bio" maxLength={300} value={form.bio} onChange={set("bio")} /></div>
        <label className="flex items-start gap-3 rounded-xl bg-muted p-3 text-sm">
          <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} aria-label="Acepto compartir mi ubicación" className="mt-0.5" />
          <span>Acepto que VenusApp use mi ubicación para mostrarme personas cercanas. Tu ubicación exacta nunca se muestra a otros.</span>
        </label>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full rounded-full bg-brand">{busy ? "Guardando…" : "Guardar y empezar"}</Button>
      </form>
    </main>
  );
}

function Swipe({ userId }: { userId: string }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"swipe" | "matches">("swipe");
  const candidates = useQuery({ queryKey: ["candidates", userId], queryFn: () => getCandidates(userId) });
  const matches = useQuery({ queryKey: ["matches", userId], queryFn: () => getMatches(userId) });
  const [index, setIndex] = useState(0);
  const [newMatch, setNewMatch] = useState<Profile | null>(null);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);
  const current = candidates.data?.[index];

  async function choose(like: boolean) {
    if (!current) return;
    setDx(0);
    setIndex((i) => i + 1);
    const matched = await decide(userId, current.id, like);
    if (matched) {
      setNewMatch(current);
      void qc.invalidateQueries({ queryKey: ["matches", userId] });
    }
  }

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-5 font-sans">
      <header className="mb-6 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 sm:flex sm:justify-between">
        <h1 className="bg-brand bg-clip-text font-display text-3xl font-extrabold text-transparent">VenusApp</h1>
        <button onClick={signOut} className="text-sm text-muted-foreground sm:order-last">Salir</button>
        <nav className="col-span-2 flex gap-1 justify-self-center rounded-full bg-muted p-1 text-sm font-semibold">
          {(["swipe", "matches"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 transition ${tab === t ? "bg-background text-primary shadow-sm" : "text-muted-foreground"}`}>
              {t === "swipe" ? "Descubrir" : `Matches (${matches.data?.length ?? 0})`}
            </button>
          ))}
        </nav>
      </header>

      {tab === "swipe" ? (
        <div className="mx-auto w-full max-w-sm">
          {candidates.isPending ? <p className="mt-20 text-center text-muted-foreground">Buscando personas…</p> : current ? (
            <>
              <div
                className="relative aspect-[3/4] w-full cursor-grab touch-none select-none overflow-hidden rounded-3xl bg-muted shadow-xl"
                style={{ transform: `translateX(${dx}px) rotate(${dx / 20}deg)`, transition: start.current === null ? "transform .25s" : "none" }}
                onPointerDown={(e) => { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={(e) => { if (start.current !== null) setDx(e.clientX - start.current); }}
                onPointerUp={() => { start.current = null; if (dx > 110) void choose(true); else if (dx < -110) void choose(false); else setDx(0); }}
              >
                <img src={current.photoUrl} alt={current.name} draggable={false} fetchPriority="high" className="h-full w-full object-cover" />
                {dx > 40 && <span className="absolute left-5 top-6 -rotate-12 rounded-lg border-4 border-like px-3 py-1 text-2xl font-extrabold text-like">LIKE</span>}
                {dx < -40 && <span className="absolute right-5 top-6 rotate-12 rounded-lg border-4 border-nope px-3 py-1 text-2xl font-extrabold text-nope">NOPE</span>}
                <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-foreground/90 to-transparent p-5 pt-20 text-background">
                  <h2 className="font-display text-3xl font-bold">{current.name}, {current.age}</h2>
                  {current.bio && <p className="mt-2">{current.bio}</p>}
                </div>
              </div>
              <div className="mt-6 flex justify-center gap-8">
                <button aria-label="No me gusta" onClick={() => void choose(false)}
                  className="grid size-16 place-items-center rounded-full border-2 border-nope bg-background text-3xl text-nope shadow-md transition hover:scale-110">✕</button>
                <button aria-label="Me gusta" onClick={() => void choose(true)}
                  className="grid size-16 place-items-center rounded-full bg-brand text-3xl text-primary-foreground shadow-md transition hover:scale-110">♥</button>
              </div>
            </>
          ) : (
            <div className="mt-20 text-center">
              <p className="font-display text-2xl font-bold">No hay más perfiles por ahora</p>
              <p className="mt-2 text-muted-foreground">Vuelve más tarde para ver gente nueva.</p>
            </div>
          )}
        </div>
      ) : (matches.data?.length ?? 0) === 0 ? (
        <p className="mt-20 text-center text-muted-foreground">Aún no tienes matches. ¡Sigue deslizando!</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {matches.data?.map((m) => (
            <li key={m.id} className="overflow-hidden rounded-2xl bg-card shadow-sm">
              <img src={m.photoUrl} alt={m.name} loading="lazy" className="aspect-square w-full object-cover" />
              <p className="p-2 font-semibold">{m.name}, {m.age}</p>
            </li>
          ))}
        </ul>
      )}

      {newMatch && (
        <div className="fixed inset-0 z-10 grid place-items-center bg-foreground/80 p-6 text-center text-background">
          <div>
            <p className="bg-brand bg-clip-text font-display text-5xl font-extrabold text-transparent">¡Es un match!</p>
            <img src={newMatch.photoUrl} alt={newMatch.name} className="mx-auto mt-6 size-36 rounded-full border-4 border-primary object-cover" />
            <p className="mt-4">A {newMatch.name} también le gustas.</p>
            <button onClick={() => setNewMatch(null)} className="mt-6 rounded-full bg-brand px-6 py-2 font-semibold text-primary-foreground">Seguir deslizando</button>
          </div>
        </div>
      )}
    </main>
  );
}
