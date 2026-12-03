ALTER TABLE public.profiles
  ADD COLUMN gender text CHECK (gender IN ('mujer','hombre')),
  ADD COLUMN interested_in text CHECK (interested_in IN ('mujeres','hombres','ambos')),
  ADD COLUMN marital_status text CHECK (marital_status IN ('soltero','divorciado','viudo','separado','casado')),
  ADD COLUMN has_children boolean,
  ADD COLUMN children_count int NOT NULL DEFAULT 0 CHECK (children_count BETWEEN 0 AND 20),
  ADD COLUMN looking_for text CHECK (looking_for IN ('relacion','amistad','charlar'));
CREATE INDEX profiles_gender_idx ON public.profiles (gender);