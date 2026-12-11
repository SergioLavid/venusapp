# VenusApp — Panel de Administración (plan, sin implementar)

Solo plan. No se cambió código, datos, permisos ni configuración. El plan de seguridad C1–C5 anterior sigue vigente y está guardado en el historial (commit 39527e7); este panel depende de él.

## Estado actual [Confirmado en modo lectura]
- Rutas: `/`, `/auth`, `/auth/callback`, `/app` (bajo `_authenticated`). No hay rutas de administración.
- No hay tablas de roles, suscripciones ni pagos. Tablas: profiles, likes, messages, private_info, blocks, reports.
- `supabaseAdmin` solo se usa en `src/lib/account.functions.ts` (borrar cuenta).
- [Pendiente] Que `/app` no dependa de ningún campo de rol, y el estado real de C1–C5 en la base.

## Requisito previo
Aplicar antes C1 (can_view_profile) y C2 (helpers de un argumento). Un panel sobre permisos defectuosos heredaría el fallo.

## Arquitectura
```text
Navegador (/admin/*)  --solo UI, nunca decide permisos-->
  createServerFn + requireSupabaseAuth + requirePermission('x')
     -> comprueba permiso en BD (has_permission)
     -> lee/escribe con supabaseAdmin solo columnas permitidas
     -> escribe admin_audit_log (misma operación)
Base de datos: tablas admin_* sin acceso directo desde el cliente
```
- Toda lectura y acción del panel pasa por funciones de servidor. El cliente no consulta tablas `admin_*` directamente.
- El permiso se valida en cada función de servidor y, como segunda capa, en la base (funciones SECURITY DEFINER que comprueban `auth.uid()`).
- Nunca se usa `user_metadata`, el correo ni un UUID escrito en el código del cliente para decidir permisos.

## Esquema propuesto (requiere migración M1)
- `admin_role` (enum): `owner`, `moderator`, `support`, `analyst`, `finance`, `admin_manager`.
- `admin_permission` (enum): `overview.read`, `users.read`, `users.suspend`, `reports.read`, `reports.resolve`, `tech.read`, `stats.read`, `billing.read`, `settings.write`, `admins.manage`, `audit.read`.
- `admin_roles(user_id, role, granted_by, granted_at)` — PK (user_id, role).
- `admin_role_permissions(role, permission)` — tabla fija sembrada por migración; `owner` tiene todos.
- `admin_audit_log(id, actor_id, action, target_type, target_id, details jsonb, result, created_at)` — solo inserción.
- `account_status(user_id, status: active|suspended|banned, reason, until, updated_by, updated_at)` — separada de profiles (distintas reglas de acceso).
- `report_status` en `reports`: columnas nuevas `status` (open/in_review/resolved/dismissed, por defecto open), `resolved_by`, `resolved_at`, `resolution_note`. Los datos existentes quedan como `open`.
- `app_settings(key, value jsonb, updated_by, updated_at)`.
- Suscripciones/pagos: **sin tablas** hasta elegir proveedor (ver abajo).

### RLS y grants
- RLS activado en todas; ninguna política para `anon` ni `authenticated` en `admin_roles`, `admin_role_permissions`, `admin_audit_log`, `app_settings`, `account_status` (solo `service_role`). Lectura propia opcional: `admin_roles` con `user_id = (select auth.uid())` para que la UI sepa qué mostrar (solo cosmético).
- `admin_audit_log`: sin UPDATE/DELETE para nadie salvo `service_role`; además trigger que rechaza UPDATE/DELETE incluso a `service_role` (inmutable; borrar solo por migración aprobada).
- `has_permission(_perm)`: STABLE SECURITY DEFINER, `search_path = public`, un solo argumento, usa `auth.uid()`; no permite consultar permisos de terceros. EXECUTE solo a `authenticated` y `service_role`; revocado de `public, anon`.
- Ningún administrador puede concederse a sí mismo ni dar un rol superior al suyo; solo `owner` asigna `owner`, `finance` o `admins.manage`. Debe quedar siempre al menos un `owner` (trigger).
- Suspensión efectiva: `get_candidates`, `can_view_profile` y la política de envío de mensajes excluyen cuentas suspendidas o baneadas (parte de M2).

## Bootstrap del primer administrador
1. El Director General crea su cuenta normal en VenusApp y confirma el correo.
2. Me indica en el chat el correo de esa cuenta.
3. Consulto en modo lectura el UUID de `auth.users` con ese correo y te lo muestro para que lo confirmes (no se asume que tu ID de Lovable coincide).
4. Con tu aprobación expresa, una migración de datos inserta una única fila `owner` para ese UUID y registra `bootstrap` en la auditoría.
5. La migración solo inserta si no existe ningún `owner` (no puede repetirse para tomar el control).
6. Después, nuevos admins solo se crean desde el panel (permiso `admins.manage`), nunca por registro ni por metadatos.

## Rutas y archivos previstos
- `src/routes/_authenticated/admin/route.tsx` — layout; `beforeLoad` llama a `getMyAdminAccess` en servidor y redirige a `/app` si no es admin (solo comodidad, la seguridad está en el servidor).
- `admin/index.tsx` resumen · `admin/users.tsx` · `admin/reports.tsx` · `admin/tech.tsx` · `admin/stats.tsx` · `admin/billing.tsx` (deshabilitado) · `admin/settings.tsx` · `admin/admins.tsx` · `admin/audit.tsx`.
- `src/lib/admin/permissions.server.ts` — `requirePermission(userId, perm)` vía RPC/consulta con supabaseAdmin.
- `src/lib/admin/audit.server.ts` — `logAdminAction(...)`; si falla el registro, la acción se cancela.
- `src/lib/admin/*.functions.ts` — funciones de servidor por sección.
- `src/test/admin-*.test.ts` — pruebas.

## Funciones de servidor (cada una: auth + permiso + auditoría si escribe)
| Función | Permiso | Devuelve / hace |
|---|---|---|
| getMyAdminAccess | — | roles y permisos propios |
| getOverview | overview.read | conteos: usuarios, nuevos 7d, matches, denuncias abiertas |
| listUsers / getUser | users.read | id, nombre, edad, fecha alta, correo confirmado sí/no, estado, nº denuncias. Sin teléfono, GPS ni mensajes |
| setAccountStatus | users.suspend | suspender/reactivar/banear con motivo |
| listReports / resolveReport | reports.read / reports.resolve | motivo, detalles, perfil público y foto principal del denunciado |
| getTechStatus | tech.read | estado de servicios y errores recientes, sin datos personales |
| getStats | stats.read | agregados sin identificar personas (mínimo de grupo 5) |
| getSettings / updateSetting | — / settings.write | ajustes de la app |
| listAdmins / grantRole / revokeRole | admins.manage | con reglas anti-escalada |
| listAudit | audit.read | registro, filtrable |

## Privacidad
- Nunca se muestran contraseñas, teléfono, coordenadas, datos de tarjeta ni mensajes privados. No existe ninguna función que lea `messages` o `private_info` para el panel.
- Moderación ve solo la denuncia y el perfil público. [Decisión] Si en el futuro se necesita ver mensajes denunciados, solo los que la persona denunciante adjunte voluntariamente al denunciar, con registro en auditoría.
- Correo del usuario: [Decisión] mostrarlo enmascarado (s***@dominio) solo a `support`/`owner`.

## Suscripciones y pagos (deshabilitado)
- La sección muestra "Pagos no configurados". No se inventan ingresos ni planes.
- Opciones: Stripe o Paddle gestionados por Lovable (sin cuenta propia ni claves); Paddle actúa como vendedor y gestiona impuestos. La activación se hace desde el editor de Lovable.
- Cuando se elija: tabla `subscriptions` con estado e identificadores del proveedor (nunca datos de tarjeta), actualizada solo por webhooks con firma verificada; permiso `billing.read` solo para `owner` y `finance`. Requiere su propia migración y aprobación.

## Pruebas
- Usuario común: cada función admin responde no autorizado; `/admin` redirige; consultas directas a `admin_*` con su sesión devuelven vacío o error.
- Sin sesión: todo denegado (anon sin EXECUTE ni lectura).
- Escalada: moderador intenta grantRole, darse owner, editar la auditoría, insertar en `admin_roles` desde el cliente → denegado.
- Último owner no se puede revocar.
- Por rol: matriz rol × función, una prueba por celda (permitido/denegado).
- Aislamiento: ninguna respuesta contiene phone, latitude, longitude ni cuerpos de mensajes.
- Auditoría: cada acción de escritura crea una fila; UPDATE/DELETE sobre la auditoría falla.
- Suspensión: un suspendido no aparece en candidatos ni puede enviar mensajes.
- Bootstrap: segunda ejecución no crea otro owner.
- Manual: navegador con cuenta común, moderador y owner.

## Etapas (cada migración necesita tu autorización separada)
| Etapa | Contenido | ¿Migración? |
|---|---|---|
| 0 | C1 + C2 del plan de seguridad | Sí (ya planificada) |
| 1 | M1: enums, tablas admin, has_permission, auditoría inmutable, grants | **Sí** |
| 2 | Bootstrap owner (migración de datos con tu UUID) | **Sí** |
| 3 | Layout, acceso, resumen, auditoría y gestión de admins | No |
| 4 | M2: estado de denuncias y de cuenta + exclusión de suspendidos | **Sí** |
| 5 | Usuarios y moderación | No |
| 6 | Estado técnico y estadísticas | No |
| 7 | Configuración (app_settings ya en M1) | No |
| 8 | Pagos: solo tras elegir proveedor | Sí, futura |

Para cada migración presentaré antes: propósito, SQL, objetos y datos afectados, riesgos, pruebas, respaldo y reversión, y esperaré tu autorización expresa.

### Reversión
- M1: migración nueva que elimina tablas/funciones admin (no afecta datos de usuarios); antes, exportar `admin_audit_log`.
- M2: columnas nuevas con valor por defecto; revertir = nueva migración que las quita y restaura las funciones previas.
- Código: rutas `/admin` aisladas; se retiran sin tocar `/app`.

## Riesgos
- Uso de `supabaseAdmin` salta RLS: el control depende de `requirePermission` en cada función; se mitiga con un envoltorio único y pruebas por función.
- Cuenta owner comprometida = control total: [Decisión] exigir segundo factor (MFA) para administradores.
- Estadísticas pequeñas pueden identificar personas: umbral mínimo de grupo.
- Retención de auditoría y de denuncias: [Decisión legal] plazo.

## Decisiones pendientes del Director General
1. Aprobar el orden de etapas y que C1–C2 vayan primero.
2. Correo de la cuenta que será owner.
3. Roles secundarios iniciales y su matriz de permisos (propuesta arriba).
4. ¿MFA obligatorio para administradores?
5. Mostrar correo enmascarado a soporte: sí/no.
6. Suspensión con fecha de fin o indefinida; baneo vs. suspensión.
7. Plazo de retención de auditoría.
8. Proveedor de pagos (más adelante).
