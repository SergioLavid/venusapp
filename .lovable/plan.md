# VenusApp — Etapa 1: auditoría de seguridad y plan de correcciones

## Hallazgos confirmados (lectura de código y consultas de solo lectura)

1. **can_view_profile** (migración 0003): concede acceso con cualquier fila de `likes` entre ambos, sin filtrar `is_like`. Un "pasar" (is_like=false) da visibilidad permanente del perfil y de sus fotos (la política de storage `View avatars of visible profiles` usa la misma función). Los bloqueos sí se respetan.
2. **Permisos de funciones**: `can_view_profile`, `get_candidates`, `is_match`, `is_blocked_between` → EXECUTE solo para `authenticated` y `service_role`; `anon` = false (confirmado). No hay GRANT de tablas públicas a `anon`. Todas tienen `SET search_path = public`.
   - Riesgo: `is_match(_a,_b)` e `is_blocked_between(_a,_b)` aceptan UUID arbitrarios → un usuario autenticado puede consultar si dos terceros son match o se bloquean (fuga de información). No usan auth.uid().
   - `get_candidates` con auth.uid() nulo devuelve vacío (CTE `me` vacío); correcto. Devuelve `distance_km` redondeado (mín. 1 km): permite trilateración aproximada — pendiente de decidir si redondear a tramos.
   - Pendiente de verificación: grants por defecto de funciones futuras (`ALTER DEFAULT PRIVILEGES`).
3. **deleteMyAccount** (`src/lib/account.functions.ts`):
   - Ignora errores de `storage.list`, `storage.remove`, y de los deletes de `private_info`, `blocks`, `reports`; solo comprueba `deleteUser`.
   - `list(userId, {limit:100})` sin paginación.
   - Cascadas confirmadas: auth.users → profiles (CASCADE) → likes, messages (CASCADE). `blocks`, `reports`, `private_info` sin FK: dependen del borrado manual.
   - Quedan: denuncias **contra** el usuario (`reports.reported`) — conservarlas puede ser legítimo para moderación (pendiente decisión legal). Mensajes enviados por el usuario se borran también de la conversación del otro (por cascada).
   - No hay triggers en `auth.*` (confirmado). Orden no transaccional: si falla a mitad, quedan datos parciales.
4. **Edad**: solo `profiles.age int CHECK 18–99` editable libremente por el propio usuario (política UPDATE own) y un botón "Soy mayor de 18 años" en el cliente. No hay fecha de nacimiento ni control de cambios.
5. **Re-registro tras eliminación**: no existe ninguna restricción.

## Secuencia de cambios pequeños

### C1 — Arreglar can_view_profile (prioridad crítica)
- Migración: `CREATE OR REPLACE FUNCTION public.can_view_profile` con la rama de likes así:
  - `l.liker = auth.uid() AND l.liked = target AND l.is_like` (yo di like → sigo viendo a quien me interesa), o
  - `l.liked = auth.uid() AND l.liker = target AND l.is_like` (me dio like),
  - mantener bloqueo y compatibilidad igual; mantener auth.uid() nulo ⇒ false (añadir `auth.uid() IS NOT NULL AND` explícito).
  - Comparar como uuid (castear `_target` con validación) en vez de `::text` en columnas, para usar índices.
- Mantener REVOKE/GRANT existentes en la misma migración.
- Datos: sin cambios en filas.
- Pruebas: SQL en transacción con `set local role authenticated` + `request.jwt.claims` para A, B, C: pasar ⇒ no visible (si incompatibles), like ⇒ visible, bloqueo ⇒ no visible, anon ⇒ error de permiso. Test Vitest de la regla espejo en `src/lib/venus.ts` si se extrae.
- Reversión: migración nueva con la definición anterior (guardada en 0003).

### C2 — Endurecer is_match / is_blocked_between
- Migración: añadir condición `auth.uid() IN (_a,_b)` o reemplazar por variantes de un argumento usadas en políticas de `messages`. Sin cambio de permisos de rol.
- Archivos: ninguno de cliente (solo políticas los usan) — verificar con `rg`.
- Pruebas: consultar par ajeno ⇒ false; enviar mensaje entre matches sigue funcionando.
- Reversión: restaurar definición previa.

### C3 — Borrado de cuenta íntegro y verificable
- Archivo: `src/lib/account.functions.ts`.
  - Comprobar cada `error` y abortar antes de `deleteUser` si algo falla (mensaje genérico, log interno).
  - Paginar `storage.list` hasta vaciar la carpeta; verificar con un `list` final vacío.
  - Orden: storage → private_info → blocks (ambos sentidos) → reports hechos por el usuario → deleteUser (cascada profiles/likes/messages) → verificación final por `count` en cada tabla.
- Opcional en migración: función `public.purge_user(uuid)` SECURITY DEFINER solo `service_role`, para borrar en una transacción las tablas sin FK.
- Decisión pendiente: denuncias recibidas (`reported`) — conservar con plazo o anonimizar.
- Pruebas: cuenta de prueba con fotos, likes, mensajes, bloqueo y denuncia; tras borrar, consultas de conteo = 0; datos de otro usuario intactos.
- Reversión: código anterior por git; no hay cambio de esquema obligatorio.

### C4 — Fecha de nacimiento y bloqueo de 48 h
- Migración aditiva:
  - Tabla `public.age_records(user_id uuid PK, birth_date date, birth_date_changed_at timestamptz, review_status text default 'pending')`, solo lectura propia; escritura solo vía función.
  - Función `set_birth_date(date)` SECURITY DEFINER: exige ≥18 años, rechaza si `now() - changed_at < 48h`, y tras un cambio posterior al primero marca `review_status='pending'`.
  - Trigger en `profiles` que recalcule `age` desde `birth_date` e impida editar `age` directamente (trigger, no CHECK, porque depende de la fecha actual).
  - Backfill: usuarios existentes sin fecha → `review_status='needs_birth_date'`, se les pide al entrar; `age` se conserva hasta entonces.
- Archivos: `src/routes/_authenticated/app.tsx` (formulario: fecha en vez de edad), `src/lib/venus.ts`.
- Verificación real de edad (documento/proveedor externo): pendiente de decidir proveedor; la etapa 1 solo deja el estado `pending` y quien lo revisa (requiere roles admin, `user_roles`, fuera de esta etapa).
- Pruebas: Vitest de cálculo de edad y regla 48 h; SQL: cambio a las 47 h rechazado, a las 49 h aceptado y marcado para revisión; menor de 18 rechazado.
- Reversión: desactivar trigger; columnas/tabla quedan marcadas DEPRECATED.

### C5 — Espera de 7 días tras eliminación voluntaria
- Migración: tabla `public.deletion_cooldowns(email_hash text, phone_hash text, deleted_at timestamptz, expires_at timestamptz)` sin grants a anon/authenticated; solo `service_role`. Hash HMAC con secreto del servidor (nunca texto plano).
- `deleteMyAccount` inserta los hashes antes de borrar; tarea programada borra filas expiradas.
- Comprobación en el registro: servidor verifica email (antes de signUp) y teléfono (al guardar perfil). Pendiente: el registro hoy llama a auth directamente desde el cliente; habrá que pasar por una función de servidor o un hook de auth.
- Distinción: `deletion_cooldowns` (voluntaria, 7 días, automática) ≠ futura `account_suspensions` (infracciones, decidida por moderación) ≠ `blocks` (entre usuarios).
- Legal: pendiente de validar con asesoría (RGPD/ley local) la base para retener hashes 7 días e informarlo en la política de privacidad.
- Pruebas: borrar y reintentar con mismo correo/teléfono ⇒ rechazado; tras expiración simulada ⇒ permitido.
- Reversión: dejar de consultar la tabla; borrar filas.

## Dependencias y orden
```text
C1 → C2 (independientes, primero)
C3 → C5 (C5 amplía el borrado)
C4 independiente; verificación humana requiere roles admin (etapa posterior)
```

## Pendientes de verificación
- Default privileges para funciones nuevas en `public`.
- Si existen cuentas de prueba reales para las pruebas manuales.
- Comportamiento exacto del cliente de registro para interceptar correos en cooldown.
- Criterio legal de retención (denuncias recibidas, hashes).

## Fuera de alcance
Diseño, funciones comerciales, chat nuevo, intereses y publicación.
