-- Rollback for c1_c2_access_hardening: restores the exact previous definitions and grants.
CREATE OR REPLACE FUNCTION public.can_view_profile(_target text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT _target = auth.uid()::text
  OR (
    NOT EXISTS (SELECT 1 FROM public.blocks b WHERE (b.blocker = auth.uid() AND b.blocked::text = _target) OR (b.blocked = auth.uid() AND b.blocker::text = _target))
    AND (
      EXISTS (
        SELECT 1 FROM public.likes l
        WHERE (l.liker = auth.uid() AND l.liked::text = _target)
           OR (l.liked = auth.uid() AND l.liker::text = _target)
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles me, public.profiles o
        WHERE me.id = auth.uid() AND o.id::text = _target
          AND me.gender IS NOT NULL AND o.gender IS NOT NULL
          AND (me.interested_in = 'ambos' OR (me.interested_in = 'mujeres' AND o.gender = 'mujer') OR (me.interested_in = 'hombres' AND o.gender = 'hombre'))
          AND (o.interested_in = 'ambos' OR (o.interested_in = 'mujeres' AND me.gender = 'mujer') OR (o.interested_in = 'hombres' AND me.gender = 'hombre'))
      )
    )
  )
$function$;
GRANT EXECUTE ON FUNCTION public.is_match(uuid, uuid), public.is_blocked_between(uuid, uuid) TO authenticated;
DROP POLICY IF EXISTS "Read own conversations" ON public.messages;
CREATE POLICY "Read own conversations" ON public.messages FOR SELECT TO authenticated
  USING (((auth.uid() = sender) OR (auth.uid() = recipient)) AND (NOT is_blocked_between(sender, recipient)));
DROP POLICY IF EXISTS "Send to matches" ON public.messages;
CREATE POLICY "Send to matches" ON public.messages FOR INSERT TO authenticated
  WITH CHECK ((auth.uid() = sender) AND is_match(sender, recipient) AND (NOT is_blocked_between(sender, recipient)));
DROP POLICY IF EXISTS "See own likes and matched likes" ON public.likes;
CREATE POLICY "See likes involving me" ON public.likes FOR SELECT TO authenticated
  USING ((auth.uid() = liker) OR (auth.uid() = liked));
DROP FUNCTION IF EXISTS public.blocked_with_me(uuid), public.i_am_matched_with(uuid), public.is_compatible_with_me(uuid);
COMMENT ON FUNCTION public.is_match(uuid, uuid) IS NULL;
COMMENT ON FUNCTION public.is_blocked_between(uuid, uuid) IS NULL;
