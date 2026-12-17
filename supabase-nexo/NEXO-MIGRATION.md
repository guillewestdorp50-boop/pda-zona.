# NEXO — migración aislada a Supabase

Esta rama es un entorno de migración. No cambia el backend de producción ni la rama `main`.\n\n**Aislamiento obligatorio:** el repositorio ya contiene `supabase/` con migraciones de otros módulos PDA. NEXO vive exclusivamente en `supabase-nexo/`. Ejecutar comandos de Supabase siempre con `--workdir supabase-nexo`; nunca aplicar desde la carpeta `supabase/` ni desde la raíz.

## Estado

- Núcleo original recuperado desde `exploradores-robot-lab` y conservado en `supabase-nexo/functions/nexo-api/worker.js`.
- Adaptador de ejecución Supabase en `supabase-nexo/functions/nexo-api/index.ts`.
- Esquema Postgres en `supabase-nexo/migrations/20261217000000_nexo_core.sql`, incluida la lista privada de dispositivos autorizados para simulacro.
- Se mantienen los endpoints y contratos HTTP del Worker original.
- Se preservan los IDs UUID, PBKDF2 salts/hashes, encryption_salt, hashes de sesión, expiraciones y documentos cifrados opacos.
- No se importaron datos de usuarios ni se ejecutó ninguna migración contra una instancia Supabase real.\n- Se verificó el esquema real de D1: 2 usuarios, 3 sesiones y 6 documentos en el último recuento; estos valores pueden cambiar mientras Cloudflare siga activo.\n- Se preparó `scripts/migrate-nexo-d1-to-supabase.mjs`: lectura D1, validación de colisiones, inserción no destructiva, verificación SHA-256 y detección de cambios concurrentes. Su modo predeterminado es simulación.
- Se recuperaron el cliente web/Android 1.0.231 y el cliente Windows 1.0.220, incluidos sus recursos 3D locales.\n- Se agregó una Edge Function separada para análisis visual, manteniendo el contrato `/api/vision`.\n- No se desplegó ninguna Edge Function.

## Servicios de inferencia previstos (sin pago obligatorio)

- Texto: AI Horde, seleccionando dinámicamente un worker Llama disponible mediante su API compatible con OpenAI. Acceso anónimo sin registro; la cola es comunitaria y la prioridad anónima es baja. La disponibilidad y latencia dependen de los workers conectados.
- Voz: Groq Whisper Large v3 Turbo mediante `GROQ_API_KEY`. El plan Free publica 10 solicitudes/minuto y 100/día, además de límites de segundos de audio; la función no hace fallback a otro modelo. La clave se guarda como secreto de Edge Function, nunca en el repositorio ni en Android.\n- Visión: OpenRouter con el enrutador `openrouter/free`, que selecciona modelos multimodales gratuitos aptos para imágenes. Requiere `OPENROUTER_API_KEY`; la cuenta gratuita permite 50 solicitudes diarias y 20 por minuto sin comprar créditos. No comprar los 10 USD que elevan el límite. Se usa exclusivamente el router de modelos gratuitos, sin fallback a modelos pagos.
- No se usa Groq para texto Llama: sus modelos Llama 3.1 8B y Llama 3.3 70B fueron retirados del uso Free/Developer el 16-08-2026 según su documentación oficial.
- Si no hay workers Llama disponibles o el proveedor de voz supera su cuota, NEXO devuelve un error recuperable; no cambia silenciosamente a un modelo distinto ni activa facturación.

## Secretos requeridos para el despliegue de prueba

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY` (solo para transcripción de voz)\n- `OPENROUTER_API_KEY` (solo para análisis visual gratuito)\n- `CLOUDFLARE_API_TOKEN` (solo lectura D1 para el proceso de migración)\n- `CLOUDFLARE_ACCOUNT_ID`\n- `CLOUDFLARE_D1_DATABASE_ID`

No guardar secretos en GitHub, archivos de configuración versionados, APK ni frontend.

## Compatibilidad que debe superar la prueba

- Registro/login/logout con el mismo formato de token y los mismos hashes PBKDF2.
- Recuperación de registro incompleto y creación transaccional de usuario + sesión.
- Sincronización GET/POST con IV, ciphertext y control de revisión; los datos siguen cifrados en el cliente.
- Chat y actualización de memoria con la personalidad e instrucciones originales de NEXO.
- Transcripción de audio en español, comandos locales de Chispa y acciones estructuradas de TV.
- Autorización de simulacro y entrega del modelo 3D de Chispa.
- Límites de tamaño, errores, CORS y tiempos de espera.

## Comandos de despliegue (solo después de conectar el proyecto de prueba)\n\n```bash\nsupabase --workdir supabase-nexo link --project-ref TU_PROJECT_REF\nsupabase --workdir supabase-nexo db push\nsupabase --workdir supabase-nexo functions deploy nexo-api\nsupabase --workdir supabase-nexo functions deploy nexo-vision\n```\n\n## Orden seguro de migración

1. Ejecutar pruebas automatizadas y revisión de tipos.
2. Crear un proyecto Supabase Free de prueba y aplicar la migración SQL allí.
3. Configurar secretos únicamente en Supabase.
4. Ejecutar primero `NEXO D1 to Supabase data migration` en modo simulación. Solo después de revisar el resultado, ejecutar con `apply=true` para copiar las tres tablas; el proceso nunca borra ni modifica D1.
5. Ejecutar pruebas de registro, sesión, sincronización cifrada, chat, voz, TV y Chispa con cuentas de prueba.
6. Comparar datos y respuestas, probar Android y Windows.
7. Hacer una sincronización final controlada de sesiones/documentos y, solo después de aprobación explícita, planificar el cambio de endpoint. Mantener Cloudflare disponible como reversión hasta confirmar estabilidad.

## Restricciones

- No modificar `main`.
- No borrar ni limpiar datos locales, D1 o backups.
- No ejecutar importaciones con historial vacío.
- No desactivar Cloudflare ni rotar credenciales hasta completar la validación.
- No habilitar planes pagos, créditos automáticos ni top-ups.
