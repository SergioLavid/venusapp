import { supabase } from "@/integrations/supabase/client";

export type Profile = { id: string; name: string; age: number; bio: string; photo_path: string; photoUrl: string };

export async function withPhotos(rows: Omit<Profile, "photoUrl">[]): Promise<Profile[]> {
  if (rows.length === 0) return [];
  const { data } = await supabase.storage.from("avatars").createSignedUrls(rows.map((r) => r.photo_path), 3600);
  return rows.map((r, i) => ({ ...r, photoUrl: data?.[i]?.signedUrl ?? "" }));
}

export async function getMyProfile(userId: string) {
  const { data, error } = await supabase.from("profiles").select("id,name,age,bio,photo_path").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function getCandidates(userId: string) {
  const { data: mine } = await supabase.from("likes").select("liked").eq("liker", userId);
  const seen = new Set((mine ?? []).map((l) => l.liked));
  const { data, error } = await supabase.from("profiles").select("id,name,age,bio,photo_path").neq("id", userId).limit(200);
  if (error) throw error;
  return withPhotos((data ?? []).filter((p) => !seen.has(p.id)));
}

export async function getMatches(userId: string) {
  const { data, error } = await supabase.from("likes").select("liker,liked,is_like").eq("is_like", true);
  if (error) throw error;
  const iLiked = new Set((data ?? []).filter((l) => l.liker === userId).map((l) => l.liked));
  const ids = (data ?? []).filter((l) => l.liked === userId && iLiked.has(l.liker)).map((l) => l.liker);
  if (ids.length === 0) return [];
  const { data: ps } = await supabase.from("profiles").select("id,name,age,bio,photo_path").in("id", ids);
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
