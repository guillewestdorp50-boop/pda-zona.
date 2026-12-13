# NEXO — motor local gratuito (implementación experimental)

## Objetivo
Que NEXO pueda responder sin cuotas de proveedor ni cobros por consulta, ejecutando el modelo dentro del teléfono. Tras descargar el modelo una vez, la conversación normal se procesa localmente sin internet.

## Estado real
- Integración experimental de LiteRT-LM añadida en esta rama.
- Puente Android NexoLocalAiBridge.kt: descarga en almacenamiento privado, validación de tamaño y SHA-256, inicialización e inferencia en un executor de fondo.
- robot.html: botón de descarga y prioridad local para conversación normal; CONTROL/TV conserva su ruta especializada.
- Dependencia fijada: LiteRT-LM Android 0.19.1.
- Modelo fijado: Qwen3.5-0.8B int8, 964.657.152 bytes (aprox. 920 MiB), SHA-256 d6702088983b3a997db5299558a37d2fd924a94daf2b09bd42c4e618c6f694a4, revisión HF 7c656dc9e84b135df6b702e54fbe14a05c67abb8.
- Modelo con licencia Apache-2.0; no se incluye dentro del APK.
- CI completo correcto en el commit 3617955dee60659e1add37b12c08b27da21a25e9: pruebas de comandos/Worker, compilación Android Java/recursos y compilación de las variantes debug + localAiDebug. APK separada generada y subida como artefacto de CI por 7 días.
- No hay todavía inferencia validada en un teléfono real. No declarar terminado ni publicar.

## Arquitectura
1. Runtime Android oficial LiteRT-LM (API Kotlin), backend CPU, ventana configurada a 2.048 tokens y salida máxima a 256 tokens.
2. Modelo Qwen3.5-0.8B descargado desde Hugging Face con revisión fijada, tamaño exacto y SHA-256 verificados antes de instalarlo en almacenamiento privado.
3. Motor y conversación con un único executor propietario; descarga, carga e inferencia fuera del hilo UI.
4. Cuando el modelo está instalado, la conversación normal se resuelve primero localmente. Las intenciones detectadas de CONTROL/TV siguen usando el Worker especializado; si no está disponible, el modelo local puede responder, pero no afirma que ejecutó la orden.
5. El historial y memoria persistentes siguen en el almacenamiento local actual. Al comenzar una sesión local se incorpora perfil, memoria y recuperación contextual; los turnos siguientes usan el estado conversacional local.
6. Las actualizaciones IA de memoria remota se omiten cuando el modelo local está instalado, para no gastar cuota en conversación local.
7. La voz nativa Android/TTS sigue separada. El reconocimiento nativo de voz puede depender del motor instalado en Android; ASR remoto y algunas funciones de CONTROL/TV pueden seguir necesitando conexión/cuota. No afirmar que todas las funciones son offline.
8. No enviar conversaciones a proveedores alternativos ni agregar telemetría.

## Límites de hardware y uso
- La descarga inicial ocupa aproximadamente 920 MiB; conviene usar Wi-Fi y requiere al menos 1,6 GB libres para descargar/instalar.
- La inferencia requiere más RAM que el tamaño del archivo. El puente exige al menos 1,9 GB de RAM disponible al iniciar y rechaza la carga si no se cumple; esto es un umbral preventivo, no una certificación.
- No se puede prometer compatibilidad con todos los teléfonos de 3–4 GB. La compatibilidad real de Moto G14 y Samsung A12 debe probarse en esos equipos.
- La ejecución consume CPU, batería y puede calentar el teléfono. No tiene límite diario del proveedor, pero no significa recursos físicos infinitos.

## Funciones que deben conservarse
No modificar los disparadores exactos simulacro y fin del simulacro, memoria/historial, Chispa, avatar, CONTROL/TV, voz, respaldos ni actualizador. El motor local no debe afirmar que ejecutó acciones que no se confirmaron.

## Criterios para aceptar/publicar
- CI Android :app:assembleDebug correcto con LiteRT-LM y Kotlin.
- Verificar descarga real y SHA-256 contra el manifiesto.
- Inferencia de ida y vuelta y conversación de varios turnos.
- Modo avión tras descargar el modelo, confirmando respuesta local.
- Medir RAM, latencia, batería y temperatura; probar cierre/reapertura.
- Regresión de memoria/historial, comandos protegidos, Chispa, voz, CONTROL, respaldos y actualizador.
- Obtener APK experimental separada como artefacto de CI. No fusionar ni publicar sobre la versión estable 1.0.228 sin pruebas reales y autorización explícita.

## Referencias técnicas
- LiteRT-LM Android: https://ai.google.dev/edge/litert-lm/android
- Modelo y manifiesto: https://huggingface.co/litert-community/Qwen3.5-0.8B
- LiteRT-LM releases: https://github.com/google-ai-edge/LiteRT-LM/releases
