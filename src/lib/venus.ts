import { supabase } from "@/integrations/supabase/client";

const COLS = "id,name,age,bio,photo_path,photos,interests,gender,interested_in,marital_status,has_children,children_count,looking_for";

export type Row = {
  id: string; name: string; age: number; bio: string; photo_path: string; photos: string[]; interests: string[];
  gender: string | null; interested_in: string | null; marital_status: string | null;
  has_children: boolean | null; children_count: number; looking_for: string | null;
  distance_km?: number | null;
};
export type Profile = Row & { photoUrls: string[] };
export type Filters = { minAge: number; maxAge: number; maxKm: number | null; interests: string[] };
export const DEFAULT_FILTERS: Filters = { minAge: 18, maxAge: 99, maxKm: null, interests: [] };

export const MARITAL: Record<string, string> = { soltero: "Soltero/a", divorciado: "Divorciado/a", separado: "Separado/a", viudo: "Viudo/a", casado: "Casado/a" };
export const LOOKING: Record<string, string> = { relacion: "Relación estable", amistad: "Amistad", charlar: "Charlar" };
export const INTERESTS = ["Música", "Viajes", "Deportes", "Cine", "Lectura", "Cocina", "Arte", "Naturaleza", "Mascotas", "Tecnología", "Baile", "Fotografía", "Videojuegos", "Gastronomía", "Fitness"];
export const REPORT_REASONS: Record<string, string> = {
  perfil_falso: "Perfil falso", acoso: "Acoso", contenido_inapropiado: "Contenido inapropiado",
  menor_de_edad: "Parece menor de edad", spam: "Spam o estafa", otro: "Otro",
};

/** Genders a person wants to see, from their "interested_in" choice. */
export function wantedGenders(interestedIn: string | null): string[] {
  if (interestedIn === "mujeres") return ["mujer"];
  if (interestedIn === "hombres") return ["hombre"];
  if (interestedIn === "ambos") return ["mujer", "hombre"];
  return [];
}

/** True when each person's gender is one the other wants to meet. */
export function isCompatible(me: Pick<Row, "gender" | "interested_in">, other: Pick<Row, "gender" | "interested_in">) {
  return !!other.gender && !!me.gender &&
    wantedGenders(me.interested_in).includes(other.gender) &&
    wantedGenders(other.interested_in).includes(me.gender);
}

export async function withPhotos(rows: Row[]): Promise<Profile[]> {
  const paths = rows.flatMap((r) => [r.photo_path, ...r.photos]).filter(Boolean);
  if (paths.length === 0) return rows.map((r) => ({ ...r, photoUrls: [] }));
  const { data } = await supabase.storage.from("avatars").createSignedUrls(paths, 3600);
  const urls = new Map((data ?? []).map((d) => [d.path ?? "", d.signedUrl]));
  return rows.map((r) => ({ ...r, photoUrls: [r.photo_path, ...r.photos].map((p) => urls.get(p) ?? "").filter(Boolean) }));
}

export async function getMyProfile(userId: string) {
  const { data, error } = await supabase.from("profiles").select(COLS).eq("id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getCandidates(me: Pick<Row, "gender" | "interested_in">, f: Filters) {
  const { data, error } = await supabase.rpc("get_candidates", {
    _min_age: f.minAge, _max_age: f.maxAge, _max_km: f.maxKm as number, _interests: f.interests,
  });
  if (error) throw error;
  return withPhotos((data ?? []).filter((p) => isCompatible(me, p)));
}

export async function getMatches(userId: string) {
  const { data, error } = await supabase.from("likes").select("liker,liked,is_like").eq("is_like", true);
  if (error) throw error;
  const iLiked = new Set((data ?? []).filter((l) => l.liker === userId).map((l) => l.liked));
  const ids = (data ?? []).filter((l) => l.liked === userId && iLiked.has(l.liker)).map((l) => l.liker);
  if (ids.length === 0) return [];
  const { data: blocks } = await supabase.from("blocks").select("blocked");
  const blocked = new Set((blocks ?? []).map((b) => b.blocked));
  const { data: ps } = await supabase.from("profiles").select(COLS).in("id", ids.filter((i) => !blocked.has(i)));
  return withPhotos(ps ?? []);
}

/** Saves a like/pass and returns true when it creates a mutual match. */
export async function decide(userId: string, otherId: string, isLike: boolean) {
  const { error } = await supabase.from("likes").upsert({ liker: userId, liked: otherId, is_like: isLike });
  if (error) throw error;
  if (!isLike) return false;
  const { data } = await supabase.from("likes").select("is_like").eq("liker", otherId).eq("liked", userId).maybeSingle();
  return data?.is_like === true;
}

export async function getMessages(userId: string, otherId: string) {
  const { data, error } = await supabase.from("messages").select("id,sender,recipient,body,created_at")
    .or(`and(sender.eq.${userId},recipient.eq.${otherId}),and(sender.eq.${otherId},recipient.eq.${userId})`)
    .order("created_at", { ascending: true }).limit(500);
  if (error) throw error;
  return data ?? [];
}

export async function sendMessage(userId: string, otherId: string, body: string) {
  const { error } = await supabase.from("messages").insert({ sender: userId, recipient: otherId, body });
  if (error) throw error;
}

export async function blockUser(userId: string, otherId: string) {
  const { error } = await supabase.from("blocks").upsert({ blocker: userId, blocked: otherId });
  if (error) throw error;
}

export async function reportUser(userId: string, otherId: string, reason: string, details: string) {
  const { error } = await supabase.from("reports").insert({ reporter: userId, reported: otherId, reason, details });
  if (error) throw error;
}
