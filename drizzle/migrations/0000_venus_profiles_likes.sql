CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  age int NOT NULL CHECK (age BETWEEN 18 AND 99),
  photo_path text NOT NULL,
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in can view profiles" ON public.profiles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Insert own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
CREATE POLICY "Update own profile" ON public.profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

CREATE TABLE public.private_info (
  user_id uuid PRIMARY KEY,
  phone text NOT NULL CHECK (char_length(phone) BETWEEN 7 AND 20),
  latitude double precision NOT NULL,
  longitude double precision NOT NULL,
  location_consent boolean NOT NULL CHECK (location_consent),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.private_info TO authenticated;
GRANT ALL ON public.private_info TO service_role;
ALTER TABLE public.private_info ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own private info select" ON public.private_info FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Own private info insert" ON public.private_info FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own private info update" ON public.private_info FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.likes (
  liker uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  liked uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_like boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (liker, liked),
  CHECK (liker <> liked)
);
CREATE INDEX likes_liked_idx ON public.likes (liked);
GRANT SELECT, INSERT, UPDATE ON public.likes TO authenticated;
GRANT ALL ON public.likes TO service_role;
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "See likes involving me" ON public.likes FOR SELECT TO authenticated USING (auth.uid() = liker OR auth.uid() = liked);
CREATE POLICY "Create own likes" ON public.likes FOR INSERT TO authenticated WITH CHECK (auth.uid() = liker);
CREATE POLICY "Update own likes" ON public.likes FOR UPDATE TO authenticated USING (auth.uid() = liker) WITH CHECK (auth.uid() = liker);

CREATE POLICY "Signed-in view avatars" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars');
CREATE POLICY "Upload own avatar" ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Update own avatar" ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);