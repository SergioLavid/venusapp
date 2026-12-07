<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## VenusApp decisions
- Phone and exact location live in `private_info` (owner-only RLS); `profiles` holds only fields every signed-in user may see. Why: other users must never read contact or GPS data.
- Profile photos are in the private `avatars` bucket, shown via signed URLs. Why: workspace blocks public buckets.
- Profile and avatar reads go through public.can_view_profile (self, mutually compatible gender preference, or a likes row between them). Why: users must not browse every profile or photo.
- A match is two `likes` rows with is_like=true in both directions; data access is client-side through RLS (src/lib/venus.ts). Why: simplest model with no server code.

## Database migrations (clarifies the Lovable-managed "Database" rule above)
- Never create, edit, rename or delete files under `drizzle/` or `supabase/migrations/` by hand, and never edit the migration journal by hand. Why: Lovable owns migration history.
- Schema changes are requested from the Lovable agent and generated/applied only with Lovable's official migration tool. Why: it keeps journal and database in sync.
- Before applying any migration, present its purpose, planned SQL/changes, affected objects and data, risks, tests, backup and rollback plan. Why: changes hit preview and published app at once.
- Apply no migration or database change without the Director General's explicit approval for that specific change. Why: owner-controlled change management.
- Never edit an applied migration; revert with a new migration. Why: applied history must stay reproducible.
