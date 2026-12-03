import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "VenusApp — encuentra tu match" },
      { name: "description", content: "Desliza perfiles reales cerca de ti, da like y haz match." },
      { property: "og:title", content: "VenusApp — encuentra tu match" },
      { property: "og:description", content: "Desliza perfiles reales cerca de ti, da like y haz match." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="grid min-h-screen place-items-center px-6 text-center font-sans">
      <div className="max-w-xl">
        <h1 className="bg-brand bg-clip-text font-display text-6xl font-extrabold text-transparent sm:text-7xl">VenusApp</h1>
        <p className="mt-4 text-lg text-muted-foreground">Desliza, da like y conecta con personas cerca de ti.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link to="/auth" className="rounded-full bg-brand px-8 py-3 font-semibold text-primary-foreground shadow-lg">Crear cuenta</Link>
          <Link to="/app" className="rounded-full border border-border bg-card px-8 py-3 font-semibold">Ya tengo cuenta</Link>
        </div>
      </div>
    </main>
  );
}
