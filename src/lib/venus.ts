import { supabase } from "@/integrations/supabase/client";

const COLS = "id,name,age,bio,photo_path,gender,interested_in,marital_status,has_children,children_count,looking_for";

type Row = {
  id: string; name: string; age: number; bio: string; photo_path: string;
  gender: string | null; interested_in: string | null; marital_status: string | null;
  has_children: boolean | null; children_count: number; looking_for: string | null;
};
export type Profile = Row & { photoUrl: string };

export const MARITAL: Record<string, string> = { soltero: "Soltero/a", divorciado: "Divorciado/a", separado: "Separado/a", viudo: "Viudo/a", casado: "Casado/a" };
export const LOOKING: Record<string, string> = { relacion: "Relación estable", amistad: "Amistad", charlar: "Charlar" };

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
  if (rows.length === 0) return [];
  const { data } = await supabase.storage.from("avatars").createSignedUrls(rows.map((r) => r.photo_path), 3600);
  return rows.map((r, i) => ({ ...r, photoUrl: data?.[i]?.signedUrl ?? "" }));
}

export async function getMyProfile(userId: string) {
  const { data, error } = await supabase.from("profiles").select(COLS).eq("id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getCandidates(userId: string, me: Pick<Row, "gender" | "interested_in">) {
  const { data: mine } = await supabase.from("likes").select("liked").eq("liker", userId);
  const seen = new Set((mine ?? []).map((l) => l.liked));
  const { data, error } = await supabase.from("profiles").select(COLS).neq("id", userId).in("gender", wantedGenders(me.interested_in)).limit(200);
  if (error) throw error;
  return withPhotos((data ?? []).filter((p) => !seen.has(p.id) && isCompatible(me, p)));
}

export async function getMatches(userId: string) {
  const { data, error } = await supabase.from("likes").select("liker,liked,is_like").eq("is_like", true);
  if (error) throw error;
  const iLiked = new Set((data ?? []).filter((l) => l.liker === userId).map((l) => l.liked));
  const ids = (data ?? []).filter((l) => l.liked === userId && iLiked.has(l.liker)).map((l) => l.liker);
  if (ids.length === 0) return [];
  const { data: ps } = await supabase.from("profiles").select(COLS).in("id", ids);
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
