# NEXO — migración aislada a Supabase

Esta rama es un entorno de migración. No cambia el backend de producción ni la rama `main`.

**Aislamiento obligatorio:** el repositorio ya contiene `supabase/` con migraciones de otros módulos PDA. NEXO vive exclusivamente en `supabase-nexo/`. Ejecutar comandos de Supabase siempre con `--workdir supabase-nexo`; nunca aplicar desde la carpeta `supabase/` ni desde la raíz.

## Estado

- Núcleo original recuperado desde `exploradores-robot-lab` y conservado en `supabase-nexo/supabase/functions/nexo-api/worker.js`.
- Adaptador de ejecución Supabase en `supabase-nexo/supabase/functions/nexo-api/index.ts`.
- Esquema Postgres en `supabase-nexo/supabase/migrations/20261217000000_nexo_core.sql`, incluida la lista privada de dispositivos autorizados para simulacro.
- Se mantienen los endpoints y contratos HTTP del Worker original.
- Se preservan los IDs UUID, PBKDF2 salts/hashes, encryption_salt, hashes de sesión, expiraciones y documentos cifrados opacos.
- No se importaron datos de usuarios ni se ejecutó ninguna migración contra una instancia Supabase real.
- Se verificó el esquema real de D1: 2 usuarios, 3 sesiones y 6 documentos cifrados en el último recuento; esos seis documentos son memoria, enciclopedia y ajustes por cuenta. Los audios no están en D1: permanecen en IndexedDB local y el respaldo `NEXO_MEMORY_BACKUP` los exporta como `audioMessages`. El documento `memory` cifrado más grande mide 1.301.078 bytes y queda por debajo del límite original de 1.400.000; la importación conserva su ciphertext byte por byte, sin descifrarlo.
- Se agregó una tabla `nexo_audio_messages` y un bucket privado `nexo-audio`. El cliente cifra cada audio con la misma clave AES-GCM derivada de la contraseña antes de subirlo; solo se almacenan ciphertext, IV y metadatos, nunca audio en claro ni huellas del contenido original. El importador `NEXO_MEMORY_BACKUP` combina el historial y los audios con los datos locales, sin vaciar el teléfono. El botón **SINCRONIZAR AUDIOS CIFRADOS** requiere confirmación; después, los nuevos audios se respaldan automáticamente y se recuperan bajo demanda en otros dispositivos.
- Se preparó `scripts/migrate-nexo-d1-to-supabase.mjs`: lectura D1, validación de colisiones, inserción no destructiva, verificación SHA-256 y detección de cambios concurrentes. Su modo predeterminado es simulación.
- Se recuperaron el cliente web/Android 1.0.230 (versionCode 231) y el cliente Windows 1.0.220, incluidos sus recursos 3D locales.
- Se agregó una Edge Function separada para análisis visual, manteniendo el contrato `/api/vision`.
- No se desplegó ninguna Edge Function.

## Servicios de inferencia previstos (sin pago obligatorio)

- Texto: AI Horde, seleccionando dinámicamente un worker Llama disponible mediante su API compatible con OpenAI. Acceso anónimo sin registro; la cola es comunitaria y la prioridad anónima es baja. La disponibilidad y latencia dependen de los workers conectados.
- Voz: Groq Whisper Large v3 Turbo mediante `GROQ_API_KEY`. El plan Free publica 10 solicitudes/minuto y 100/día, además de límites de segundos de audio; la función no hace fallback a otro modelo. La clave se guarda como secreto de Edge Function, nunca en el repositorio ni en Android.
- Visión: OpenRouter con el enrutador `openrouter/free`, que selecciona modelos multimodales gratuitos aptos para imágenes. Requiere `OPENROUTER_API_KEY`; la cuenta gratuita permite 50 solicitudes diarias y 20 por minuto sin comprar créditos. No comprar los 10 USD que elevan el límite. Se usa exclusivamente el router de modelos gratuitos, sin fallback a modelos pagos.
- No se usa Groq para texto Llama: sus modelos Llama 3.1 8B y Llama 3.3 70B fueron retirados del uso Free/Developer el 16-08-2026 según su documentación oficial.
- Si no hay workers Llama disponibles o el proveedor de voz supera su cuota, NEXO devuelve un error recuperable; no cambia silenciosamente a un modelo distinto ni activa facturación.

## Secretos requeridos para el despliegue de prueba

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY` (solo para transcripción de voz)
- `OPENROUTER_API_KEY` (solo para análisis visual gratuito)
- `CLOUDFLARE_API_TOKEN` (solo lectura D1 para el proceso de migración)
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_D1_DATABASE_ID`

No guardar secretos en GitHub, archivos de configuración versionados, APK ni frontend.

## Compatibilidad que debe superar la prueba

- Registro/login/logout con el mismo formato de token y los mismos hashes PBKDF2.
- Recuperación de registro incompleto y creación transaccional de usuario + sesión.
- Sincronización GET/POST con IV, ciphertext y control de revisión; los datos siguen cifrados en el cliente.
- Importar el respaldo NEXO_MEMORY_BACKUP completo en el cliente de prueba, comprobar historial y audios locales, ejecutar la sincronización de audios cifrados y reproducir audios desde un segundo dispositivo.
- Chat y actualización de memoria con la personalidad e instrucciones originales de NEXO.
- Transcripción de audio en español, comandos locales de Chispa y acciones estructuradas de TV.
- Autorización de simulacro y entrega del modelo 3D de Chispa.
- Límites de tamaño, errores, CORS y tiempos de espera.

## Comandos de despliegue (solo después de conectar el proyecto de prueba)

```bash
supabase --workdir supabase-nexo link --project-ref TU_PROJECT_REF
supabase --workdir supabase-nexo db push
supabase --workdir supabase-nexo functions deploy nexo-api
supabase --workdir supabase-nexo functions deploy nexo-vision
```

## Orden seguro de migración

1. Ejecutar pruebas automatizadas y revisión de tipos.
2. Crear un proyecto Supabase Free de prueba y aplicar la migración SQL allí.
3. Configurar secretos únicamente en Supabase.
4. Ejecutar primero `NEXO D1 to Supabase data migration` en modo simulación. Solo después de revisar el resultado, ejecutar con `apply=true` para copiar las tres tablas; el proceso nunca borra ni modifica D1.
5. Restaurar el respaldo JSON original en un cliente de prueba y usar **SINCRONIZAR AUDIOS CIFRADOS** para subir los 413 audios desde IndexedDB a Storage; el archivo local y D1 permanecen intactos.
6. Ejecutar pruebas de registro, sesión, sincronización cifrada, chat, voz, TV y Chispa con cuentas de prueba.
7. Comparar datos y respuestas, probar Android y Windows.
8. Hacer una sincronización final controlada de sesiones/documentos y, solo después de aprobación explícita, planificar el cambio de endpoint. Mantener Cloudflare disponible como reversión hasta confirmar estabilidad.

## Restricciones

- No modificar `main`.
- No borrar ni limpiar datos locales, D1 o backups.
- No ejecutar importaciones con historial vacío.
- No desactivar Cloudflare ni rotar credenciales hasta completar la validación.
- No habilitar planes pagos, créditos automáticos ni top-ups.
