# NOVA BOT

Bot de WhatsApp en Node.js para entretenimiento y conexión de solo lectura con NOVA MUSIC.

## Incluye

- Webhook de WhatsApp Cloud API (verificación GET y recepción POST).
- Respuestas básicas, ayuda y estado de salud en `/health`.
- Juegos: trivia, acertijos, chistes, puntos y ranking (los puntos viven en memoria y se reinician al reiniciar el servidor).
- Búsqueda en Supabase de canciones con `is_published = true`.
- Envío de canciones como documento/archivo por WhatsApp, descargando únicamente la canción solicitada.
- Conversación con IA opcional cuando se configura `OPENAI_API_KEY`.

## Despliegue en Botkeep

1. Importa este repositorio privado desde GitHub.
2. Selecciona una aplicación Node.js.
3. Comando de inicio: `npm start`.
4. Configura las variables de entorno indicadas abajo en el panel de Botkeep. No subas un archivo `.env` al repositorio.
5. Expón el puerto asignado por Botkeep. El servidor escucha en `SERVER_PORT` o `PORT` y en `0.0.0.0`.
6. Cuando Botkeep proporcione un dominio HTTPS, configura en Meta el webhook:
   - Callback URL: `https://TU-DOMINIO/webhook`
   - Verify token: el mismo valor de `WHATSAPP_VERIFY_TOKEN`
   - Suscribe el campo `messages`.
7. Comprueba `https://TU-DOMINIO/health`; debe responder con `{"name":"NOVA BOT","status":"online"}`.

## Variables necesarias

| Variable | Uso |
| --- | --- |
| `SERVER_PORT` o `PORT` | Puerto del servidor asignado por Botkeep |
| `WHATSAPP_TOKEN` | Token de acceso de WhatsApp Cloud API |
| `WHATSAPP_PHONE_NUMBER_ID` | ID del número de teléfono en Meta |
| `WHATSAPP_VERIFY_TOKEN` | Secreto que eliges para verificar el webhook |
| `META_APP_SECRET` | App Secret de Meta para validar firma del webhook (recomendado) |
| `META_GRAPH_API_VERSION` | Versión Graph API habilitada para tu aplicación |
| `SUPABASE_URL` | URL del proyecto Supabase |
| `SUPABASE_ANON_KEY` | Clave anon/public, nunca service_role |
| `OPENAI_API_KEY` | Opcional: habilita conversación con IA |
| `OPENAI_MODEL` | Modelo opcional; por defecto `gpt-4.1-mini` |
| `MAX_AUDIO_BYTES` | Límite de descarga por canción; por defecto 90 MiB |

## Comandos de WhatsApp

- `ayuda`
- `trivia`
- `acertijo`
- `chiste`
- `puntos`
- `ranking`
- `buscar nombre o artista`
- `enviar 1`

## Seguridad y notas

- No guardes tokens, contraseñas ni claves privadas en GitHub.
- No uses la clave Supabase `service_role`; el bot usa la clave pública anon y solo consulta canciones publicadas.
- La política RLS de Supabase debe permitir SELECT anónimo únicamente sobre las canciones publicadas y los campos necesarios.
- El bot no modifica NOVA MUSIC ni escribe en sus tablas.
- Para entregar archivos, el número de WhatsApp debe estar registrado en Cloud API y la aplicación debe tener permisos/producto de WhatsApp configurados.
- La entrega de documentos está sujeta a los límites de tamaño, tipos MIME y reglas de WhatsApp vigentes.
- La primera versión guarda juegos, puntuaciones y búsquedas en memoria; se reinician al reiniciar el proceso.
- No procesa imágenes, audio entrante, grupos ni mensajes interactivos todavía.
- No incluye mensajes promocionales masivos ni envíos a personas que no hayan iniciado conversación.

## Desarrollo local

```bash
npm install
cp .env.example .env
npm start
```

Necesitas Node.js 20 o superior.
