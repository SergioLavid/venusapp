import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Chispa — encuentra tu match" },
      { name: "description", content: "Desliza perfiles, da like y descubre tus matches." },
      { property: "og:title", content: "Chispa — encuentra tu match" },
      { property: "og:description", content: "Desliza perfiles, da like y descubre tus matches." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Profile = { id: number; name: string; age: number; city: string; bio: string; img: string; likesYou: boolean };

const PROFILES: Profile[] = [
  { id: 1, name: "Valentina", age: 26, city: "Buenos Aires", bio: "Café, libros y caminatas largas.", img: "https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&q=70", likesYou: true },
  { id: 2, name: "Mateo", age: 29, city: "Montevideo", bio: "Guitarrista los fines de semana.", img: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=600&q=70", likesYou: true },
  { id: 3, name: "Camila", age: 24, city: "Santiago", bio: "Viajera y amante del sushi.", img: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&q=70", likesYou: false },
  { id: 4, name: "Lucas", age: 31, city: "Córdoba", bio: "Cocino mejor de lo que bailo.", img: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=600&q=70", likesYou: true },
  { id: 5, name: "Sofía", age: 27, city: "Lima", bio: "Yoga por la mañana, series por la noche.", img: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=600&q=70", likesYou: false },
];

function Index() {
  const [index, setIndex] = useState(0);
  const [matches, setMatches] = useState<Profile[]>([]);
  const [tab, setTab] = useState<"swipe" | "matches">("swipe");
  const [newMatch, setNewMatch] = useState<Profile | null>(null);
  const [dx, setDx] = useState(0);
  const start = useRef<number | null>(null);
  const current = PROFILES[index];

  function decide(like: boolean) {
    if (!current) return;
    if (like && current.likesYou) {
      setMatches((m) => [...m, current]);
      setNewMatch(current);
    }
    setDx(0);
    setIndex((i) => i + 1);
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col px-4 py-5 font-sans">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="bg-brand bg-clip-text font-display text-3xl font-extrabold text-transparent">chispa</h1>
        <nav className="flex gap-1 rounded-full bg-muted p-1 text-sm font-semibold">
          {(["swipe", "matches"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`rounded-full px-4 py-1.5 transition ${tab === t ? "bg-background text-primary shadow-sm" : "text-muted-foreground"}`}>
              {t === "swipe" ? "Descubrir" : `Matches (${matches.length})`}
            </button>
          ))}
        </nav>
      </header>

      {tab === "swipe" ? (
        current ? (
          <>
            <div
              className="relative aspect-[3/4] w-full cursor-grab touch-none select-none overflow-hidden rounded-3xl bg-muted shadow-xl"
              style={{ transform: `translateX(${dx}px) rotate(${dx / 20}deg)`, transition: start.current === null ? "transform .25s" : "none" }}
              onPointerDown={(e) => { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { if (start.current !== null) setDx(e.clientX - start.current); }}
              onPointerUp={() => { start.current = null; if (dx > 110) decide(true); else if (dx < -110) decide(false); else setDx(0); }}
            >
              <img src={current.img} alt={current.name} draggable={false} fetchPriority="high" className="h-full w-full object-cover" />
              {dx > 40 && <span className="absolute left-5 top-6 -rotate-12 rounded-lg border-4 border-like px-3 py-1 text-2xl font-extrabold text-like">LIKE</span>}
              {dx < -40 && <span className="absolute right-5 top-6 rotate-12 rounded-lg border-4 border-nope px-3 py-1 text-2xl font-extrabold text-nope">NOPE</span>}
              <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-foreground/90 to-transparent p-5 pt-20 text-background">
                <h2 className="font-display text-3xl font-bold">{current.name}, {current.age}</h2>
                <p className="text-sm opacity-80">{current.city}</p>
                <p className="mt-2">{current.bio}</p>
              </div>
            </div>
            <div className="mt-6 flex justify-center gap-8">
              <button aria-label="No me gusta" onClick={() => decide(false)}
                className="grid size-16 place-items-center rounded-full border-2 border-nope bg-background text-3xl text-nope shadow-md transition hover:scale-110">✕</button>
              <button aria-label="Me gusta" onClick={() => decide(true)}
                className="grid size-16 place-items-center rounded-full bg-brand text-3xl text-primary-foreground shadow-md transition hover:scale-110">♥</button>
            </div>
          </>
        ) : (
          <div className="mt-20 text-center">
            <p className="font-display text-2xl font-bold">No hay más perfiles por ahora</p>
            <button onClick={() => setIndex(0)} className="mt-4 rounded-full bg-brand px-6 py-2 font-semibold text-primary-foreground">Empezar de nuevo</button>
          </div>
        )
      ) : matches.length === 0 ? (
        <p className="mt-20 text-center text-muted-foreground">Aún no tienes matches. ¡Sigue deslizando!</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3">
          {matches.map((m) => (
            <li key={m.id} className="overflow-hidden rounded-2xl bg-card shadow-sm">
              <img src={m.img} alt={m.name} loading="lazy" className="aspect-square w-full object-cover" />
              <p className="p-2 font-semibold">{m.name}, {m.age}</p>
            </li>
          ))}
        </ul>
      )}

      {newMatch && (
        <div className="fixed inset-0 z-10 grid place-items-center bg-foreground/80 p-6 text-center text-background">
          <div>
            <p className="bg-brand bg-clip-text font-display text-5xl font-extrabold text-transparent">¡Es un match!</p>
            <img src={newMatch.img} alt={newMatch.name} className="mx-auto mt-6 size-36 rounded-full border-4 border-primary object-cover" />
            <p className="mt-4">A {newMatch.name} también le gustas.</p>
            <button onClick={() => setNewMatch(null)} className="mt-6 rounded-full bg-brand px-6 py-2 font-semibold text-primary-foreground">Seguir deslizando</button>
          </div>
        </div>
      )}
    </main>
  );
}
