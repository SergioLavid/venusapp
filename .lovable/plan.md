# VenusApp — Etapa 1: auditoría de seguridad y plan de correcciones (rev. 2)

Este documento es solo un plan. No se cambió código, datos, permisos ni configuración. Etiquetas: **[Confirmado]** = leído en el repositorio o consultado en la base en modo lectura; **[Pendiente]** = falta verificarlo; **[Decisión]** = tiene que decidirlo el producto o un asesor legal.

## Advertencia
No publiques VenusApp ni aceptes usuarios reales hasta cerrar C1 a C5 y revisar la política de privacidad, la moderación, la retención de datos y los requisitos de las tiendas de apps (edad, denuncias, borrado de cuenta). Ninguna migración se aplica sin tu aprobación explícita para cada cambio.

## Hallazgos confirmados

### Consumidores de las funciones con privilegios elevados [Confirmado]
| Función | Dónde se usa |
|---|---|
| `can_view_profile(text)` | Política `View own, compatible or interacted profiles` (SELECT en profiles); política de storage `View avatars of visible profiles` (`(storage.foldername(name))[1]`); dentro de `get_candidates` |
| `get_candidates(...)` | RPC desde `src/lib/venus.ts:getCandidates` |
| `is_match(uuid,uuid)` | Solo en la política `Send to matches` de messages |
| `is_blocked_between(uuid,uuid)` | Políticas `Read own conversations` y `Send to matches` de messages |

- La interfaz lee perfiles en `venus.ts` (`getMyProfile`, `getMatches`, `getCandidates`) y las fotos con `withPhotos` (signed URLs) → todo pasa por las dos políticas de arriba.
- EXECUTE: `authenticated` y `service_role` sí, `anon` no, en las cuatro funciones. Ninguna tabla pública tiene GRANT para `anon`. Todas usan `SECURITY DEFINER SET search_path = public`.
- **Fallo crítico:** `can_view_profile` concede acceso con cualquier fila de `likes` en cualquier dirección, también con `is_like=false`. Un "pasar" da acceso permanente al perfil y a las fotos.
- **Fuga:** `is_match` e `is_blocked_between` reciben dos UUID cualesquiera y no tienen en cuenta auth.uid(). Como son RPC expuestas a `authenticated`, cualquier usuario puede consultar relaciones entre dos terceros.
- `get_candidates` sin sesión devuelve un conjunto vacío. La distancia sale redondeada a 1 km como mínimo, lo que permite una trilateración aproximada [Decisión: usar tramos de distancia].
- Pendiente: los privilegios por defecto (`ALTER DEFAULT PRIVILEGES`) para funciones nuevas en public [Pendiente].

### Claves foráneas y borrado [Confirmado]
```text
auth.users ──CASCADE──> profiles ──CASCADE──> likes (liker, liked)
                                  └─CASCADE──> messages (sender, recipient)
sin FK: private_info.user_id, blocks.blocker/blocked, reports.reporter/reported
storage avatars/<uid>/...: sin FK. Sin política DELETE para usuarios (solo service_role)
triggers en auth.*: ninguno
```
- `deleteMyAccount` (`src/lib/account.functions.ts`) ignora los errores de `storage.list`, `storage.remove` y de los deletes de `private_info`, `blocks` y `reports`. Solo comprueba `deleteUser`. `list` tiene un límite de 100 elementos y no pagina.
- Por la cascada, borrar `profiles` elimina también los mensajes que el usuario envió y recibió en las conversaciones de otros. Esto choca con "no borrar mensajes de otros usuarios" [Decisión, ver C3].
- Las denuncias contra el usuario (`reports.reported`) hoy se conservan con el UUID [Decisión].

### Edad y registro [Confirmado / Pendiente]
- Solo existe `profiles.age int CHECK 18–99`, que el usuario puede editar libremente con la política UPDATE own, más un botón "Soy mayor de 18 años" en el cliente. No hay fecha de nacimiento.
- El alta llama a `supabase.auth.signUp` desde el cliente (`src/routes/auth.tsx:45`) y guarda `adult_confirmed_at` en los metadatos que el usuario puede editar. Ese dato no sirve como prueba de edad [Confirmado].
- No existe ninguna restricción después de borrar una cuenta.

### Conflicto de proceso [Confirmado]
`AGENTS.md` (línea 18) dice "Do not add or edit `supabase/migrations/` or `drizzle/`". La herramienta de migraciones de Lovable escribe en `drizzle/migrations`. Antes de C1 hay que acordar contigo el mecanismo y actualizar esa regla, o confirmar que se refiere solo a editar a mano [Decisión].

## Orden de trabajo
```text
C1+C2 (un cambio pequeño y revisable) → probar/revisar → C3 → probar/revisar → C4 → probar/revisar → C5
```

---

## C1 — Autorización de perfiles y fotos

**Regla de producto definitiva (decidida)** [Decisión resuelta]:
- Nunca se revela ni se puede deducir quién dio Like antes de un Match mutuo.
- Un Like recibido no da acceso al perfil, a las fotos, a la identidad ni a una lista de quién dio Like, aunque la compatibilidad supere el 80 %.
- Solo se sugiere a alguien cuando la compatibilidad recíproca calculada es **estrictamente mayor que 80 %** (80 % exacto no cuenta). La sugerencia no puede revelar ni dejar deducir que esa persona dio Like: ni el orden, ni una etiqueta, ni la frecuencia, ni el momento pueden depender de los likes recibidos.
- El Match solo existe cuando hay dos Likes positivos. Solo entonces la identidad aparece en Matches y se habilita el chat.
- La compatibilidad no depende del Like: una compatibilidad alta no es un Match.
- Un "No me gusta" nunca da acceso. Un bloqueo en cualquier dirección siempre deniega el acceso y excluye de las sugerencias.

**Matriz de autorización** (el bloqueo se evalúa primero y siempre deniega):

| Caso | Perfil | Fotos | Sugerencia | Nota |
|---|---|---|---|---|
| Perfil propio | Sí | Sí | — | |
| Bloqueo en cualquier dirección | No | No | No | Tiene prioridad sobre todo lo demás |
| Compatibilidad recíproca por género/preferencia | Sí (tarjeta de candidato) | Sí | Según la regla de >80 % si se aplica | Regla actual de compatibilidad; no depende de likes |
| Yo di Like positivo al otro | Sí | Sí | — | Para que pueda seguir viendo a quien elegí [Pendiente de confirmar: o bien solo mientras siga siendo compatible] |
| El otro me dio Like y no hay Match | **No** (por el Like) | **No** | No puede influir | Resuelto: NO. Si es compatible, se ve como cualquier candidato, sin señal del Like |
| Match mutuo (2 Likes positivos) | Sí | Sí | — | Identidad en Matches y chat habilitado |
| Cualquier Like negativo (`is_like=false`) | Nunca concede | Nunca concede | — | Tampoco los históricos |
| Sin sesión | No | No | No | |

**Riesgo de inferencia** [Confirmado en el código actual]: `get_candidates` excluye a quien yo ya valoré y ordena por distancia, sin mirar los likes recibidos, así que no hay una señal directa. Hay que mantenerlo así, y la sugerencia >80 % (fuera de esta etapa) tiene que respetarlo. La sección de Matches solo muestra Likes mutuos [Confirmado en `getMatches`].

**Diseño:**
- Mantener la firma `can_view_profile(text)`, porque la política de storage pasa texto. Por dentro, validar con regex de UUID antes de castear (`_target ~* '^[0-9a-f]{8}-...$'`); si no cumple, devolver false. Así se evita el error de cast y una ruta de lectura insegura.
- Comparar `uuid = uuid` (no `col::text = _target`) para usar las PK e índices `likes(liker,liked)` y `likes_liked_idx`, y `blocks(blocker,blocked)` y `blocks_blocked_idx`.
- Rama de likes: `EXISTS(likes WHERE liker=auth.uid() AND liked=t AND is_like)` más la rama de match mutuo. **Sin rama "me dio Like"** (decidido).
- Mantener `REVOKE ... FROM public, anon` / `GRANT ... TO authenticated, service_role`.

**Efecto en usuarios existentes:** quien hoy ve un perfil solo por un "pasar" deja de verlo. Esto es lo buscado. Antes de aplicar, mide el impacto con una consulta de solo lectura: cuántos pares dependen solo de likes negativos [Pendiente].

**Archivos:** migración nueva `drizzle/migrations/000N_fix_can_view_profile.sql` (vía herramienta). Ninguno de interfaz. Revisar `getMatches` en `venus.ts`, que seguirá funcionando porque los matches son likes positivos.

## C2 — Funciones de relación (en el mismo cambio que C1)
- Crear un esquema `private` sin USAGE para `anon` ni `authenticated`, con `private.is_match(a,b)` y `private.is_blocked_between(a,b)` como SECURITY DEFINER, solo para las políticas.
  - Pendiente: verificar que las políticas RLS puedan llamar funciones de un esquema sin USAGE para el rol que consulta. Las políticas se evalúan con el rol del usuario, que necesita USAGE y EXECUTE. Si eso vuelve a exponerlas como RPC, la alternativa es usar funciones de un solo argumento (`i_am_matched_with(other)`, `blocked_with_me(other)`) que usan auth.uid() internamente y no permiten consultar a terceros [Pendiente: probarlo en la base de prueba antes de elegir].
- Recrear las políticas `Read own conversations` y `Send to matches` apuntando a las funciones internas. Comprobar el bloqueo en ambas direcciones (ya lo hace `is_blocked_between`).
- Revocar EXECUTE de `public.is_match` y `public.is_blocked_between` para `authenticated` y marcarlas como DEPRECATED. No se borran.
- No hay usos en el cliente [Confirmado], así que no hay cambios de interfaz.

## C3 — Borrado de cuenta idempotente y reanudable

**Clasificación de datos:**
| Dato | Acción |
|---|---|
| Fotos `avatars/<uid>/*` | Borrar (paginado) |
| private_info (teléfono, GPS) | Borrar |
| profiles, likes en ambos sentidos | Borrar |
| blocks donde es blocker | Borrar |
| blocks donde es blocked | Borrar. El otro usuario ya no lo verá: la cuenta no existe [Decisión: conservar como hash si se quiere evitar el re-contacto tras volver] |
| reports que hizo | Borrar o seudonimizar [Decisión] |
| reports contra él | Conservar minimizado y seudonimizado durante un plazo legal [Decisión legal] |
| Mensajes en conversaciones con otros | **No borrar los mensajes del otro.** Los del usuario borrado: [Decisión] borrar su contenido o marcarlos como "usuario eliminado". Requiere quitar la cascada de messages→profiles |

**Cambio de esquema necesario** (aditivo): tabla `public.account_deletions(user_id uuid PK, status text, step text, attempts int, last_error text, requested_at, completed_at)`, solo para service_role, sin grants a authenticated. Para conservar mensajes ajenos: nueva FK de messages `ON DELETE SET NULL` (columnas nullable) o una cuenta "tombstone". Esto implica cambiar restricciones existentes y requiere su propia aprobación [Decisión].

**Flujo** (sin prometer transacción distribuida):
1. Marcar `status='pending'` y bloquear el inicio de sesión. Pendiente: mecanismo, por ejemplo un ban temporal del usuario en auth [Pendiente].
2. Pasos idempotentes, cada uno registrando `step`: storage (bucle `list` paginado hasta vaciar, comprobando cada error) → private_info → blocks → reports (según la decisión) → mensajes (según la decisión) → likes → profiles → `deleteUser`.
3. Si algo falla: `status='failed'` con `last_error`. La cuenta queda desactivada, no viva. Al reintentar, la misma función retoma desde `step`.
4. Reconciliación: tarea de servidor que reintenta los `failed`/`pending` antiguos y verifica residuos.
5. `completed` solo después de verificar que no queda nada.

**Archivos:** `src/lib/account.functions.ts` y posiblemente un nuevo `src/lib/account-deletion.server.ts`, más la migración de `account_deletions`. La interfaz (botón) queda fuera de esta etapa.

**Verificación de residuos:** conteo de 0 en cada tabla para el uid y lista de storage vacía. Conteos de las cuentas B y C iguales antes y después (sus perfiles, likes entre ellas, sus mensajes).

## C4 — Fecha de nacimiento y bloqueo de cambios
- **Alta:** fecha de nacimiento obligatoria. La edad se calcula en el servidor con una función `age_on(birth_date, current_date)` en zona `UTC`. El cliente solo muestra el resultado. Cumpleaños el 29 de febrero: en años no bisiestos se cuenta desde el 1 de marzo [Decisión].
- **Tablas:** `public.age_records(user_id PK, birth_date date, set_at timestamptz, last_approved_change_at timestamptz)` y `public.age_change_requests(id, user_id, requested_birth_date, status pending/approved/rejected, created_at, reviewed_by, reviewed_at)`, más `public.audit_log`. RLS: el usuario lee lo suyo. Escritura solo a través de funciones.
- **Semántica de 48 h:** se cuentan desde `set_at` (primer registro) o desde el último cambio aprobado.
  - Dentro de las 48 h: se permite corregir directamente, una sola vez [Decisión].
  - Después de las 48 h: se crea una solicitud `pending` y la fecha y la edad no cambian hasta su aprobación.
- **Revisión:** necesita `app_role` y `user_roles` con el rol `moderator` y `has_role`. Si esto queda fuera de alcance, las solicitudes se quedan pendientes sin habilitar ningún cambio.
- **Edad derivada:** un trigger en profiles impide escribir `age` desde el cliente y lo rellena desde `age_records` (trigger, no CHECK). `get_candidates` sigue usando `age`.
- **Backfill:** no se inventa ninguna fecha. Los usuarios existentes quedan en el estado "falta fecha" (sin fila en `age_records`). Pantalla obligatoria al entrar, y no aparecen en candidatos hasta completarla. Su `age` actual se conserva.
- **Archivos:** formulario de perfil en `src/routes/_authenticated/app.tsx`, más `src/lib/venus.ts` y una función de servidor nueva para guardar la fecha.

## C5 — Espera de 7 días tras eliminación voluntaria
- **Tabla** `public.deletion_cooldowns(kind 'email'|'phone', hmac bytea, key_version int, expires_at timestamptz, PK(kind,hmac))`. Solo service_role, sin texto en claro.
- **Normalización:** correo en minúsculas y sin espacios (sin quitar puntos ni el "+", salvo decisión). Teléfono en E.164 con libphonenumber.
- **HMAC-SHA256** con un secreto nuevo solo de servidor (`COOLDOWN_HMAC_KEY`). Las colisiones son despreciables. Rotación: guardar `key_version` y comprobar contra las versiones vigentes durante 7 días.
- **Flujo de servidor:** el alta pasa de `signUp` en el cliente a una función de servidor que comprueba el cooldown y luego crea la cuenta. Al guardar o verificar el teléfono se comprueba también en el servidor. Pendiente: hoy el teléfono no se verifica por SMS [Pendiente / Decisión].
- **Anti-enumeración:** mensaje genérico ("No se pudo completar el registro, inténtalo más tarde") e igual para cuenta existente y para cooldown. Límite de intentos por IP y por hash en el servidor.
- **Limpieza:** borrado de filas con `expires_at < now()` una vez al día, más la comprobación de `expires_at` en cada consulta.
- **Separación de conceptos:** `deletion_cooldowns` (voluntaria, automática, 7 días) ≠ futura `account_suspensions` (moderación, con motivo y revisión) ≠ `blocks` (entre dos usuarios).
- **Legal:** base jurídica y aviso en la política de privacidad [Decisión legal].

---

## Criterios de aceptación y pruebas
Se hacen solo con 2 o 3 cuentas de prueba (A, B, C) con correos de prueba y datos inventados. Nunca con datos personales reales.

- **C1, con SQL/RLS** (transacción con `set local role authenticated` y `request.jwt.claims`; siempre ROLLBACK):
  - A ve su propio perfil.
  - A, compatible con B, ve a B y sus fotos.
  - A pasa a C (incompatible) y no ve a C ni sus fotos.
  - A da like a C y ve a C.
  - C recibió un Like de A, no son compatibles y no hay Match: C no ve a A ni sus fotos.
  - C recibió un Like de A, es compatible y no hay Match: C ve a A solo como candidato normal. Su lugar y sus datos son idénticos a los que tendría sin ese Like (se compara con y sin la fila de likes).
  - No existe ninguna consulta ni RPC que devuelva quién me dio Like antes del Match.
  - Hay Match A↔B: ambos se ven en Matches y pueden chatear. Con un solo Like, el chat se rechaza.
  - Bloqueo en cualquier dirección: no hay perfil, ni fotos, ni sugerencia.
  - Regla >80 % (cuando se implemente): con 80 % exacto no se sugiere y con 80,01 % sí, sin cambiar por los Likes recibidos. Va como test Vitest de la función de umbral.
  - Bloqueo A→B o B→A: ninguno ve al otro.
  - `anon` recibe un error de permiso.
  - `_target` con un valor que no es UUID devuelve false sin error.
- **C2:**
  - A no puede consultar `is_match(B,C)` (error de permiso).
  - En un match A↔B, enviar y leer mensajes funciona.
  - Con bloqueo en cualquier dirección, falla.
- **C3, integración:**
  - La cuenta A tiene fotos, likes, mensajes con B, un bloqueo y una denuncia.
  - Tras borrar A, los residuos son 0 y los datos de B y C quedan intactos según la decisión sobre mensajes.
  - Simular un fallo a mitad: queda `failed` y el reintento termina en `completed`.
- **C4:**
  - Menor de 18: rechazado.
  - Cambio a las 47 h: permitido una vez, o según la decisión.
  - Cambio a las 49 h: queda pendiente y la edad no cambia.
  - Escribir `age` desde el cliente: rechazado.
  - Usuario sin fecha: no aparece en candidatos.
- **C5:**
  - Reintentar el alta con el mismo correo o teléfono (incluidas variantes de mayúsculas y formato) en menos de 7 días: rechazado con un mensaje genérico.
  - Con una expiración simulada: permitido.
  - Exceso de intentos: limitado.
- **Vitest:** cálculo de edad (incluido el 29 de febrero), normalización de correo y teléfono, matriz de C1 en espejo si se extrae a `venus.ts`.

## Respaldo y reversión
- Antes de cada migración: copia de solo lectura de las definiciones actuales (funciones y políticas) y de las filas afectadas (likes, blocks, messages, reports) en un archivo privado [Pendiente: confirmar con Lovable el mecanismo de copia de seguridad de Cloud].
- Migraciones siempre aditivas. Nunca editar migraciones ya aplicadas. Revertir con una migración nueva que restaure la definición anterior. Lo retirado se marca como DEPRECATED, no se borra.
- No tocar `drizzle/migrations` a mano. Resolver antes el conflicto con AGENTS.md.
- La misma instancia sirve la vista previa y la app publicada: cualquier migración afecta a ambas. Por eso hace falta tu aprobación por cambio.

## Archivos y objetos que se tocarían
- **C1+C2:** 1 migración (`can_view_profile`, esquema y funciones internas, 2 políticas de messages, revokes).
- **C3:** `src/lib/account.functions.ts`, `src/lib/account-deletion.server.ts` (nuevo), 1 o 2 migraciones (`account_deletions`, FK de messages según la decisión).
- **C4:** 1 o 2 migraciones (`age_records`, `age_change_requests`, `audit_log`, roles opcionales, trigger), `src/routes/_authenticated/app.tsx`, `src/lib/venus.ts`, función de servidor nueva, tests en `src/test/`.
- **C5:** 1 migración (`deletion_cooldowns`), secreto nuevo, función de servidor de alta, `src/routes/auth.tsx`, tarea de limpieza diaria.

## Decisiones de producto pendientes
0. ~~¿El Like recibido da acceso?~~ Resuelto: **NO** (ver regla definitiva en C1).
1. ¿Un Like que di sigue dando acceso si la otra persona deja de ser compatible?
2. Qué hacer con los mensajes del usuario borrado en conversaciones ajenas.
3. Retención de denuncias y bloqueos.
4. Corrección de la fecha de nacimiento dentro de las 48 h y regla del 29 de febrero.
5. Moderadores dentro o fuera de esta etapa.
6. Verificación del teléfono por SMS.
7. Mecanismo de migraciones frente a la regla de AGENTS.md.

## Fuera de alcance
Diseño, funciones comerciales, chat nuevo, intereses y publicación.
