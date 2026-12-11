-- C1 + C2 + C2b: pending approval. Do not apply until the Director General approves this exact SQL.

-- Helpers of one argument; they always derive the caller from auth.uid().
CREATE OR REPLACE FUNCTION public.blocked_with_me(_other uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR _other IS NULL THEN false ELSE EXISTS (
    SELECT 1 FROM public.blocks
    WHERE (blocker = auth.uid() AND blocked = _other)
       OR (blocker = _other AND blocked = auth.uid())) END
$$;

CREATE OR REPLACE FUNCTION public.i_am_matched_with(_other uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR _other IS NULL OR _other = auth.uid() THEN false ELSE
    EXISTS (SELECT 1 FROM public.likes WHERE liker = auth.uid() AND liked = _other AND is_like)
    AND EXISTS (SELECT 1 FROM public.likes WHERE liker = _other AND liked = auth.uid() AND is_like) END
$$;

-- Same rule as wantedGenders/isCompatible in src/lib/venus.ts, for both people.
CREATE OR REPLACE FUNCTION public.is_compatible_with_me(_other uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN auth.uid() IS NULL OR _other IS NULL OR _other = auth.uid() THEN false ELSE EXISTS (
    SELECT 1 FROM public.profiles me, public.profiles o
    WHERE me.id = auth.uid() AND o.id = _other
      AND me.gender IS NOT NULL AND o.gender IS NOT NULL
      AND ((me.interested_in = 'mujeres' AND o.gender = 'mujer')
        OR (me.interested_in = 'hombres' AND o.gender = 'hombre')
        OR (me.interested_in = 'ambos' AND o.gender IN ('mujer', 'hombre')))
      AND ((o.interested_in = 'mujeres' AND me.gender = 'mujer')
        OR (o.interested_in = 'hombres' AND me.gender = 'hombre')
        OR (o.interested_in = 'ambos' AND me.gender IN ('mujer', 'hombre')))) END
$$;

-- C1: no branch grants access because of a single Like or a pass.
CREATE OR REPLACE FUNCTION public.can_view_profile(_target text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL OR _target IS NULL THEN false
    WHEN _target = auth.uid()::text THEN true
    WHEN _target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN false
    WHEN public.blocked_with_me(_target::uuid) THEN false
    ELSE public.is_compatible_with_me(_target::uuid) OR public.i_am_matched_with(_target::uuid)
  END
$$;

-- C2: chat only while the Match is current and nobody blocked the other.
DROP POLICY IF EXISTS "Read own conversations" ON public.messages;
CREATE POLICY "Read own conversations" ON public.messages FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) IN (sender, recipient)
    AND public.i_am_matched_with(CASE WHEN sender = (SELECT auth.uid()) THEN recipient ELSE sender END)
    AND NOT public.blocked_with_me(CASE WHEN sender = (SELECT auth.uid()) THEN recipient ELSE sender END)
  );

DROP POLICY IF EXISTS "Send to matches" ON public.messages;
CREATE POLICY "Send to matches" ON public.messages FOR INSERT TO authenticated
  WITH CHECK (
    sender = (SELECT auth.uid())
    AND public.i_am_matched_with(recipient)
    AND NOT public.blocked_with_me(recipient)
  );

-- C2b: own Likes, plus incoming positive Likes only once there is a Match.
DROP POLICY IF EXISTS "See likes involving me" ON public.likes;
CREATE POLICY "See own likes and matched likes" ON public.likes FOR SELECT TO authenticated
  USING (
    liker = (SELECT auth.uid())
    OR (liked = (SELECT auth.uid()) AND is_like AND public.i_am_matched_with(liker))
  );

-- Least privilege.
REVOKE EXECUTE ON FUNCTION public.blocked_with_me(uuid), public.i_am_matched_with(uuid),
  public.is_compatible_with_me(uuid), public.can_view_profile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.blocked_with_me(uuid), public.i_am_matched_with(uuid),
  public.is_compatible_with_me(uuid), public.can_view_profile(text) TO authenticated, service_role;

-- Old two-argument helpers: no policy uses them after this migration.
REVOKE EXECUTE ON FUNCTION public.is_match(uuid, uuid), public.is_blocked_between(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.is_match(uuid, uuid) IS 'DEPRECATED: replaced by i_am_matched_with(uuid)';
COMMENT ON FUNCTION public.is_blocked_between(uuid, uuid) IS 'DEPRECATED: replaced by blocked_with_me(uuid)';
