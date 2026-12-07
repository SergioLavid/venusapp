# VenusApp — Etapa 1: auditoría de seguridad y plan de correcciones (rev. 3)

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
`AGENTS.md` (línea 18) dice "Do not add or edit `supabase/migrations/` or `drizzle/`". La herramienta de migraciones de Lovable escribe en `drizzle/migrations`. Ver "Requisito previo a C1/C2".

## Decisiones de producto aprobadas (pendientes de implementación)
Esta tarea es solo documentación: no se implementa ninguna funcionalidad. El orden y el alcance de C1 a C5 no cambian.

- **Deshacer Match:** el Match desaparece para las dos personas. El chat se cierra, el historial deja de estar disponible para ambas y no se pueden enviar mensajes nuevos. Es distinto de bloquear. Afecta a C1 (deja de haber acceso por Match) y a C2: la política de lectura de messages debe exigir un Match vigente, y queda resuelta la decisión pendiente 1.
- **Bloqueo entre dos cuentas:** es permanente entre esas dos cuentas.
  - Ambos perfiles desaparecen de las opciones, búsquedas, filtros y recomendaciones del otro.
  - No hay Likes, Match ni chat entre ellas.
  - No reaparecen aunque cambien los filtros, la ubicación o las preferencias.
  - Solo podrían volver a encontrarse si una de las dos personas crea una cuenta nueva.
  - El "No me gusta" es distinto y puede tener segunda oportunidad.
  - Afecta a C1, C2 y `get_candidates`. Pendiente: impedir también la inserción de likes entre cuentas bloqueadas.
- **Seguridad:**
  - Mínimo privilegio, con las consultas protegidas en el servidor o en la base de datos.
  - No se permiten consultas arbitrarias sobre relaciones entre terceros.
  - Las políticas RLS se mantienen y se prueban.
  - No se da por resuelto el problema con un esquema privado sin verificar USAGE, EXECUTE y la exposición de la API de datos.
- **Multidioma:**
  - La interfaz estará en español, inglés, portugués, francés y alemán.
  - Al principio se detecta el idioma del dispositivo o del navegador, y luego se puede elegir a mano.
  - La preferencia se guarda y se traduce toda la interfaz.
  - Los textos que escriben los usuarios (perfiles y conversaciones) se quedan en su idioma original, sin traducción automática en esta etapa.
  - Es un requisito aprobado y no implementado, y queda fuera de C1 a C5.

## Orden de trabajo
```text
C1+C2 (un cambio pequeño y revisable) → probar/revisar → C3 → probar/revisar → C4 → probar/revisar → C5
```

---

## Requisito previo a C1/C2 — mecanismo de migraciones [Decisión]
- Conflicto [Confirmado]: `AGENTS.md` (línea 18) prohíbe editar `drizzle/` y `supabase/migrations/`.
- Mecanismo que soporta Lovable en este proyecto [Confirmado en las instrucciones de la plataforma]: la herramienta de migraciones de Lovable genera y aplica cada migración. Escribe ella misma el archivo en `drizzle/migrations` y actualiza su journal. Nadie edita esos archivos a mano.
- Propuesta: reformular la regla de AGENTS.md como "no editar `drizzle/` ni `supabase/migrations/` a mano; los cambios de esquema se hacen solo con la herramienta de migraciones". Hace falta tu aprobación. Es un cambio de documentación y se hará en build mode, antes de la migración de C1/C2.
- Verificación antes de aplicar: copia de solo lectura de las definiciones actuales de las 4 funciones y de las 4 políticas afectadas (`pg_get_functiondef`, `pg_policies`).
- Verificación después: consultar las definiciones nuevas, los grants (`has_function_privilege`) y ejecutar las pruebas RLS de abajo.
- Reversión: una migración nueva que restaure las definiciones guardadas. Nunca se borra ni se edita una migración ya aplicada.

## C1 — Autorización de perfiles y fotos (recomendación; nada implementado)

**Reglas de producto definitivas** [Decisión resuelta]:
1. No se puede saber quién dio Like antes de un Match mutuo.
2. La compatibilidad recíproca se calcula sin mirar los Likes. Solo se recomienda con un valor **estrictamente mayor que 80 %** (80 % exacto no alcanza). Las sugerencias, su orden, etiquetas, frecuencia y momento no pueden depender de los Likes recibidos ni permitir deducirlos.
3. Un Like individual, enviado o recibido, **no** da acceso al perfil ni a las fotos, ni revela la identidad.
4. El Match existe solo con dos Likes positivos mutuos. Habilita la identidad en Matches y el chat.
5. Un "No me gusta" nunca da acceso. Un bloqueo en cualquier dirección deniega el perfil y las fotos y excluye de las sugerencias.
6. La compatibilidad por sí sola permite ver perfiles y fotos como candidato normal, sin ninguna señal de Like.

**Lógica recomendada para `can_view_profile(target)`:**
```text
target = yo                                   → true
target no es UUID válido / sin sesión          → false
bloqueo en cualquier dirección                 → false
compatibilidad recíproca  O  Match mutuo        → true
cualquier otro caso (incluye Like individual)  → false
```
- Se elimina por completo la rama que hoy da acceso por cualquier fila de `likes`, también la del Like que yo envié.
- Un Match existente mantiene el acceso mientras siga vigente, es decir, hasta que se deshaga o haya bloqueo. Esto es una recomendación coherente con el producto. Hoy no existe la acción de "deshacer Match": un Match se rompe solo si una de las dos personas cambia su Like a negativo [Pendiente: confirmar que `decide` sigue permitiéndolo].

**Matriz de autorización** (el bloqueo se evalúa primero):

| Caso | Perfil | Fotos | Sugerencia | Nota |
|---|---|---|---|---|
| Perfil propio | Sí | Sí | — | |
| Bloqueo en cualquier dirección | No | No | No | Tiene prioridad sobre todo |
| Compatibilidad recíproca (sin Likes) | Sí, como candidato | Sí | Solo si >80 % (fuera de esta etapa) | Sin señal de Like |
| Yo di Like positivo al otro | **No por el Like** | **No por el Like** | — | Solo lo veo si es candidato compatible o hay Match |
| El otro me dio Like, sin Match | **No por el Like** | **No por el Like** | No puede influir | Si es compatible, lo veo como cualquier candidato |
| Match mutuo vigente | Sí | Sí | — | Identidad en Matches y chat |
| Like negativo, en cualquier dirección | Nunca concede | Nunca concede | — | Tampoco los históricos |
| Sin sesión | No | No | No | |

**Diseño técnico:**
- Mantener la firma `can_view_profile(text)`, porque la política de storage pasa `(storage.foldername(name))[1]`, que es texto. Validar con regex de UUID antes de convertir; si no cumple, devolver false sin error.
- Comparar `uuid = uuid` para usar las PK e índices de `likes` y `blocks`. Match mutuo: dos `EXISTS` sobre la PK `(liker, liked)` con `is_like`.
- Mantener `REVOKE ... FROM public, anon` y `GRANT EXECUTE ... TO authenticated, service_role`. Esta función sí se queda accesible por RPC: con un solo argumento, solo responde "¿puedo ver yo a X?", y la respuesta coincide con lo que ya muestran las políticas.
  - Riesgo: llamarla por RPC deja saber si existe un bloqueo hacia mí, pero lo mismo se deduce al ver que el perfil desaparece. Revocar el EXECUTE directo no es posible, porque las políticas la necesitan [Pendiente: confirmarlo en la prueba].
- `get_candidates`: sigue excluyendo a quien yo ya valoré, sin usar los Likes recibidos. Verificar que la exclusión no filtra por `liked = me` [Confirmado: solo `l.liker = me.id`].

**Efecto en usuarios existentes:** quien hoy ve un perfil solo por un Like (positivo o negativo) y sin compatibilidad ni Match pierde ese acceso. Esto es lo buscado.
- Pendiente: medir antes de aplicar, con una consulta de solo lectura, cuántos pares pierden acceso y cuántos Matches siguen intactos (deberían ser todos).
- Consumidores [Confirmado]: política SELECT de `profiles`, política de storage de `avatars`, `get_candidates`. En la interfaz, `getMyProfile`, `getMatches`, `getCandidates` y `withPhotos` en `src/lib/venus.ts`. Ninguno necesita acceso por un Like individual: `getMatches` solo usa Likes mutuos.

## C2 — Funciones de relación entre usuarios (mismo cambio que C1)

**Problema** [Confirmado]: `public.is_match(uuid,uuid)` y `public.is_blocked_between(uuid,uuid)` son SECURITY DEFINER, se pueden ejecutar con `authenticated` y aceptan dos UUID cualesquiera. Así, cualquier usuario puede consultar relaciones entre terceros.

**Respuesta técnica sobre permisos** (comportamiento de PostgreSQL; [Pendiente: confirmarlo con una prueba de solo lectura/ROLLBACK]):
- Las expresiones de una política RLS se evalúan con el rol del usuario que consulta. Para llamar a una función desde una política, ese rol necesita **USAGE en el esquema** y **EXECUTE en la función**.
- Por tanto, mover las funciones a un esquema `private` sin USAGE **rompe** las políticas. Y darles USAGE las expone por RPC solo si el esquema está publicado en la API de datos [Pendiente: confirmar qué esquemas expone la API en este proyecto].
- Las subconsultas en línea en la política no sirven para los bloqueos: se ejecutan con RLS y no pueden ver las filas de bloqueo que creó la otra persona.

**Solución recomendada:** helpers de un solo argumento que sacan al usuario actual de `auth.uid()`:
- `public.i_am_matched_with(other uuid) returns boolean` → Like positivo en los dos sentidos entre `auth.uid()` y `other`.
- `public.blocked_with_me(other uuid) returns boolean` → bloqueo en cualquier dirección entre `auth.uid()` y `other`.
- Ambas `SECURITY DEFINER`, `STABLE`, `SET search_path = public`, y false si `auth.uid()` es nulo. `REVOKE` de `public` y `anon`, y `GRANT EXECUTE` a `authenticated` y `service_role`.
- Por RPC solo revelan relaciones propias. El Match ya es visible para la persona. Que alguien me bloqueó también se deduce del comportamiento, así que es un riesgo aceptado, a documentar [Decisión].

**Políticas de messages a recrear:**
- `Read own conversations`: `(auth.uid() = sender OR auth.uid() = recipient) AND NOT blocked_with_me(CASE WHEN auth.uid() = sender THEN recipient ELSE sender END)`.
- `Send to matches`: `auth.uid() = sender AND i_am_matched_with(recipient) AND NOT blocked_with_me(recipient)`.
- [Decisión]: ¿la lectura del historial también exige un Match vigente, o basta con que no haya bloqueo? Por mínimo privilegio, se recomienda exigir el Match vigente también para leer.

**Funciones antiguas:** antes de revocar, comprobar que ninguna otra política, función o vista las usa (consulta de dependencias en `pg_policies` y `pg_depend`) [Confirmado hoy: solo las dos políticas de messages; hay que repetir la comprobación justo antes de migrar]. Después:
- `REVOKE EXECUTE ... FROM public, anon, authenticated`.
- `COMMENT ... 'DEPRECATED: replaced by i_am_matched_with / blocked_with_me'`.
- No se borran.
- En el cliente no hay usos [Confirmado].

**Archivos/objetos:**
- 1 migración generada con la herramienta: `can_view_profile`, 2 helpers nuevos, 2 políticas de messages, revokes y comentarios.
- Código de la app: ninguno.
- `AGENTS.md`: regla de migraciones y una línea sobre el modelo de autorización.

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

- **C1, con SQL/RLS** (cuentas A, B, C; transacción con `set local role authenticated` y `request.jwt.claims`; siempre ROLLBACK):
  - A ve su propio perfil y sus fotos.
  - A y B compatibles, sin Likes: A ve a B y B ve a A (espejo).
  - A y C incompatibles. A da Like a C, sin Match: A **no** obtiene acceso por ese Like.
  - Espejo: C no ve a A por el Like recibido.
  - A y C incompatibles, con Likes mutuos (Match): ambos se ven en los dos sentidos.
  - Like negativo A→C o C→A, incompatibles: ninguno ve al otro.
  - Like negativo y compatibles: se ven solo como candidatos, el Like no cambia nada.
  - A y B compatibles, B da Like a A: A ve a B exactamente igual que sin el Like. Se comparan la fila de `get_candidates`, su posición y sus campos, con y sin el Like.
  - Ninguna consulta ni RPC accesible devuelve quién me dio Like antes del Match. `likes` solo deja leer filas donde soy liker o liked; revisar la interfaz para que no use las filas "liked = yo" sin Match [Pendiente: hoy `getMatches` las lee para calcular Matches, pero no las muestra].
  - Bloqueo A→B y por separado B→A, con compatibilidad y con Match: ninguno ve al otro, no hay fotos ni sugerencia.
  - Sin sesión (`anon`): error de permiso.
  - `_target` que no es UUID: devuelve false sin error.
  - Umbral >80 % (cuando se implemente, test Vitest): 80 % no se sugiere, 80,01 % sí. El resultado no cambia con los Likes recibidos.
- **C2:**
  - A no puede ejecutar `is_match(B,C)` ni `is_blocked_between(B,C)` (permiso denegado).
  - `i_am_matched_with(X)` solo informa de A.
  - Con Match A↔B, sin bloqueo: los dos pueden enviar y leer.
  - Con un solo Like, o un Like negativo: no se puede enviar.
  - Bloqueo A→B y por separado B→A: ni enviar ni leer, en ambos sentidos.
  - C no puede leer ni enviar en la conversación A↔B.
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
- **C1+C2:** actualizar la regla de AGENTS.md y 1 migración generada con la herramienta (`can_view_profile`, `i_am_matched_with`, `blocked_with_me`, 2 políticas de messages, revokes y comentarios DEPRECATED).
- **C3:** `src/lib/account.functions.ts`, `src/lib/account-deletion.server.ts` (nuevo), 1 o 2 migraciones (`account_deletions`, FK de messages según la decisión).
- **C4:** 1 o 2 migraciones (`age_records`, `age_change_requests`, `audit_log`, roles opcionales, trigger), `src/routes/_authenticated/app.tsx`, `src/lib/venus.ts`, función de servidor nueva, tests en `src/test/`.
- **C5:** 1 migración (`deletion_cooldowns`), secreto nuevo, función de servidor de alta, `src/routes/auth.tsx`, tarea de limpieza diaria.

## Decisiones de producto pendientes
0. ~~¿Un Like individual (enviado o recibido) da acceso?~~ Resuelto: **NO**.
1. ~~¿Leer el historial exige un Match vigente?~~ Resuelto: **SÍ** (al deshacer el Match se cierra el historial para ambas personas).
1b. Aceptar el riesgo de que `blocked_with_me` por RPC revele un bloqueo hacia mí.
2. Qué hacer con los mensajes del usuario borrado en conversaciones ajenas.
3. Retención de denuncias y bloqueos.
4. Corrección de la fecha de nacimiento dentro de las 48 h y regla del 29 de febrero.
5. Moderadores dentro o fuera de esta etapa.
6. Verificación del teléfono por SMS.
7. Aprobar la nueva redacción de la regla de migraciones en AGENTS.md.

## Fuera de alcance
Diseño, funciones comerciales, chat nuevo, intereses y publicación.
