ALTER TABLE public.profiles
  ADD COLUMN interests text[] NOT NULL DEFAULT '{}' CHECK (cardinality(interests) <= 10),
  ADD COLUMN photos text[] NOT NULL DEFAULT '{}' CHECK (cardinality(photos) <= 5);

CREATE TABLE public.blocks (
  blocker uuid NOT NULL,
  blocked uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker, blocked),
  CHECK (blocker <> blocked)
);
CREATE INDEX blocks_blocked_idx ON public.blocks (blocked);
GRANT SELECT, INSERT, DELETE ON public.blocks TO authenticated;
GRANT ALL ON public.blocks TO service_role;
ALTER TABLE public.blocks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own blocks select" ON public.blocks FOR SELECT TO authenticated USING (auth.uid() = blocker);
CREATE POLICY "Own blocks insert" ON public.blocks FOR INSERT TO authenticated WITH CHECK (auth.uid() = blocker);
CREATE POLICY "Own blocks delete" ON public.blocks FOR DELETE TO authenticated USING (auth.uid() = blocker);

CREATE TABLE public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter uuid NOT NULL,
  reported uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('perfil_falso','acoso','contenido_inapropiado','menor_de_edad','spam','otro')),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reporter <> reported)
);
CREATE INDEX reports_reported_idx ON public.reports (reported);
CREATE INDEX reports_reporter_idx ON public.reports (reporter);
GRANT SELECT, INSERT ON public.reports TO authenticated;
GRANT ALL ON public.reports TO service_role;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own reports select" ON public.reports FOR SELECT TO authenticated USING (auth.uid() = reporter);
CREATE POLICY "Own reports insert" ON public.reports FOR INSERT TO authenticated WITH CHECK (auth.uid() = reporter);

CREATE OR REPLACE FUNCTION public.is_blocked_between(_a uuid, _b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.blocks WHERE (blocker = _a AND blocked = _b) OR (blocker = _b AND blocked = _a))
$$;
CREATE OR REPLACE FUNCTION public.is_match(_a uuid, _b uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.likes WHERE liker = _a AND liked = _b AND is_like)
     AND EXISTS (SELECT 1 FROM public.likes WHERE liker = _b AND liked = _a AND is_like)
$$;
REVOKE EXECUTE ON FUNCTION public.is_blocked_between(uuid, uuid) FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.is_match(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_match(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_view_profile(_target text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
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
$$;

CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_pair_idx ON public.messages (sender, recipient, created_at);
CREATE INDEX messages_recipient_idx ON public.messages (recipient, created_at);
GRANT SELECT, INSERT ON public.messages TO authenticated;
GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own conversations" ON public.messages FOR SELECT TO authenticated
  USING ((auth.uid() = sender OR auth.uid() = recipient) AND NOT public.is_blocked_between(sender, recipient));
CREATE POLICY "Send to matches" ON public.messages FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = sender AND public.is_match(sender, recipient) AND NOT public.is_blocked_between(sender, recipient));
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;

-- Candidates with filters; distance is rounded and exact coordinates never leave the database.
CREATE OR REPLACE FUNCTION public.get_candidates(_min_age int, _max_age int, _max_km int, _interests text[])
RETURNS TABLE (id uuid, name text, age int, bio text, photo_path text, photos text[], interests text[],
  gender text, interested_in text, marital_status text, has_children boolean, children_count int, looking_for text, distance_km int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT p.id, p.gender, p.interested_in, pi.latitude AS lat, pi.longitude AS lng
    FROM public.profiles p LEFT JOIN public.private_info pi ON pi.user_id = p.id
    WHERE p.id = auth.uid()
  ), c AS (
    SELECT o.*, CASE WHEN me.lat IS NULL OR oi.latitude IS NULL THEN NULL ELSE
      (6371 * acos(least(1, greatest(-1, cos(radians(me.lat)) * cos(radians(oi.latitude)) * cos(radians(oi.longitude) - radians(me.lng)) + sin(radians(me.lat)) * sin(radians(oi.latitude))))))
      END AS dist
    FROM me, public.profiles o LEFT JOIN public.private_info oi ON oi.user_id = o.id
    WHERE o.id <> me.id
      AND public.can_view_profile(o.id::text)
      AND NOT EXISTS (SELECT 1 FROM public.likes l WHERE l.liker = me.id AND l.liked = o.id)
      AND o.age BETWEEN coalesce(_min_age, 18) AND coalesce(_max_age, 99)
      AND (coalesce(cardinality(_interests), 0) = 0 OR o.interests && _interests)
  )
  SELECT c.id, c.name, c.age, c.bio, c.photo_path, c.photos, c.interests, c.gender, c.interested_in, c.marital_status,
    c.has_children, c.children_count, c.looking_for, CASE WHEN c.dist IS NULL THEN NULL ELSE greatest(1, round(c.dist)::int) END
  FROM c
  WHERE _max_km IS NULL OR (c.dist IS NOT NULL AND c.dist <= _max_km)
  ORDER BY c.dist NULLS LAST
  LIMIT 100
$$;
REVOKE EXECUTE ON FUNCTION public.get_candidates(int, int, int, text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_candidates(int, int, int, text[]) TO authenticated;