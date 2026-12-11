# NOVA BOT

Bot de WhatsApp en Node.js para buscar canciones publicadas de NOVA MUSIC y enviarlas como archivos, con autorización manual e independiente de la página web.

## Funciones

- Webhook de WhatsApp Cloud API y estado de salud en `/health`.
- Búsqueda de canciones publicadas en Supabase.
- Entrega de la canción como documento/archivo por WhatsApp.
- Registro automático de solicitudes de acceso.
- Lista de solicitudes pendientes y aprobación/revocación manual por el administrador.
- Sin juegos ni respuestas de IA.

## Configuración en Botkeep

1. Usa Node.js 22 y el comando `npm start`.
2. Configura las variables de entorno indicadas abajo.
3. Ejecuta una sola vez el SQL de `supabase/nova_bot_access.sql` en Supabase > SQL Editor.
4. Reinicia el servidor.
5. Comprueba `/health`; debe responder `{"name":"NOVA BOT","status":"online"}`.

## Variables

| Variable | Uso |
| --- | --- |
| `WHATSAPP_TOKEN` | Token de WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número de WhatsApp |
| `WHATSAPP_VERIFY_TOKEN` | Token de verificación del webhook |
| `META_APP_SECRET` | Validación de firma del webhook (recomendado) |
| `META_GRAPH_API_VERSION` | Versión de Graph API; por defecto v23.0 |
| `SUPABASE_URL` | URL del proyecto Supabase |
| `SUPABASE_ANON_KEY` | Clave pública para consultar canciones publicadas |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave privada del servidor para gestionar la tabla de accesos |
| `NOVA_ADMIN_NUMBER` | WhatsApp del administrador en formato internacional, solo dígitos |
| `MAX_AUDIO_BYTES` | Límite de descarga por canción; por defecto 90 MiB |

**Seguridad:** `SUPABASE_SERVICE_ROLE_KEY` solo debe guardarse en las variables privadas de Botkeep. Nunca se comparte por chat, se coloca en el frontend ni se sube a GitHub. La tabla de accesos tiene RLS activado y no concede permisos a usuarios anónimos o autenticados.

## Comandos de usuarios

- `ayuda`
- `acceso` — registrar una solicitud de autorización
- `buscar nombre o artista` — buscar canciones (solo autorizados)
- `enviar 1` — recibir la canción como archivo (solo autorizados)

Cuando un número no autorizado intenta buscar o recibir música, su solicitud queda registrada automáticamente como pendiente.

## Comandos exclusivos del administrador

- `solicitudes` — ver solicitudes pendientes
- `aprobar 52XXXXXXXXXX` — autorizar un número
- `revocar 52XXXXXXXXXX` — retirar autorización
- `usuarios` — listar números autorizados
- `estado 52XXXXXXXXXX` — consultar el estado de un número

El número administrador se define en `NOVA_ADMIN_NUMBER`. Es independiente de los permisos de NOVA MUSIC en la web.

## Desarrollo local

```bash
npm install
cp .env.example .env
npm start
```
