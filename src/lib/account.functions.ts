import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Permanently deletes the signed-in user's account, photos and data. */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const userId = context.userId;
    const { data: files } = await supabaseAdmin.storage.from("avatars").list(userId, { limit: 100 });
    if (files && files.length > 0) {
      await supabaseAdmin.storage.from("avatars").remove(files.map((f) => `${userId}/${f.name}`));
    }
    await supabaseAdmin.from("private_info").delete().eq("user_id", userId);
    await supabaseAdmin.from("blocks").delete().or(`blocker.eq.${userId},blocked.eq.${userId}`);
    await supabaseAdmin.from("reports").delete().eq("reporter", userId);
    const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (error) {
      console.error("deleteUser failed", error);
      throw new Error("No se pudo eliminar la cuenta");
    }
    return { ok: true };
  });
