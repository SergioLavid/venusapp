CREATE OR REPLACE FUNCTION public.can_view_profile(_target text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT _target = auth.uid()::text
  OR EXISTS (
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
$$;
REVOKE EXECUTE ON FUNCTION public.can_view_profile(text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_view_profile(text) TO authenticated, service_role;

DROP POLICY "Signed-in can view profiles" ON public.profiles;
CREATE POLICY "View own, compatible or interacted profiles" ON public.profiles FOR SELECT TO authenticated USING (public.can_view_profile(id::text));

DROP POLICY "Signed-in view avatars" ON storage.objects;
CREATE POLICY "View avatars of visible profiles" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars' AND public.can_view_profile((storage.foldername(name))[1]));