# NEXO — motor local gratuito (implementación experimental)

## Objetivo
Que NEXO pueda responder sin cuotas de proveedor ni cobros por consulta, ejecutando el modelo dentro del teléfono. Tras descargar el modelo una vez, la inferencia conversacional no necesita internet.

## Estado real
- Integración experimental de LiteRT-LM añadida en esta rama.
- Puente Android NexoLocalAiBridge.kt: descarga en almacenamiento privado, validación de tamaño y SHA-256, inicialización e inferencia en un executor de fondo.
- robot.html: botón de instalación del modelo y fallback local cuando falla el Worker remoto.
- Dependencia fijada: LiteRT-LM Android 0.20.2.
- Modelo fijado: Qwen3.5-0.8B mixed 4/8-bit, 486.539.264 bytes, SHA-256 61c65dbcaa86461184df1b60a82941c5d3e65fb535411d1b2192ccf222e98b35, revisión HF 7c656dc9e84b135df6b702e54fbe14a05c67abb8.
- Modelo con licencia Apache-2.0; no se incluye dentro del APK.
- Aún no hay validación de compilación/inferencia confirmada en un teléfono real. No declarar terminado ni publicar.

## Arquitectura
1. Runtime Android oficial LiteRT-LM (API Kotlin), CPU como backend inicial compatible.
2. Modelo Qwen3.5-0.8B convertido a LiteRT-LM y descargado desde Hugging Face, con tamaño exacto y SHA-256 verificados antes de moverlo al almacenamiento privado.
3. Motor y conversación con un único executor propietario; carga e inferencia fuera del hilo UI.
4. La interfaz usa el Worker remoto mientras responde. Si falla, usa el motor local ya instalado. El modelo local conserva una conversación mientras vive el proceso y recibe historial/memoria al iniciar la sesión local.
5. El historial y memoria persistentes siguen en el almacenamiento local actual; no se borran ni migran destructivamente.
6. La voz nativa Android/TTS sigue separada. Los endpoints remotos de ASR/memoria y el análisis IA de CONTROL/TV todavía pueden requerir conexión y cuota; no afirmar que todas esas funciones son offline.
7. No enviar conversaciones a proveedores alternativos ni agregar telemetría.

## Límites de hardware y uso
- El modelo pesa aproximadamente 464 MiB. La descarga inicial usa datos y requiere espacio libre suficiente.
- El consumo RAM de inferencia es mayor que el tamaño del archivo. No se puede prometer compatibilidad en todos los teléfonos de 3–4 GB.
- Se comprueba RAM disponible antes de inicializar; el sistema informa incompatibilidad en vez de forzar una carga con riesgo de cierre.
- La ejecución consume CPU, batería y puede calentar el teléfono. No tiene límite diario del proveedor, pero no significa recursos físicos infinitos.
- La compatibilidad real de Moto G14 y Samsung A12 debe probarse en esos equipos; aún no está certificada.

## Funciones que deben conservarse
No modificar los disparadores exactos simulacro y fin del simulacro, memoria/historial, Chispa, avatar, CONTROL/TV, voz, respaldos ni actualizador. El fallback local no debe afirmar que ejecutó acciones que no se confirmaron.

## Criterios para aceptar/publicar
- CI Android :app:assembleDebug correcto con LiteRT-LM y Kotlin.
- Verificar la descarga real y SHA-256 contra el manifiesto.
- Inferencia de ida y vuelta y conversación de varios turnos.
- Modo avión tras descargar el modelo, confirmando que responde localmente.
- Medir RAM, latencia, batería y temperatura; probar cierre/reapertura.
- Regresión de memoria/historial, comandos protegidos, Chispa, voz, CONTROL, respaldos y actualizador.
- APK experimental separada. No fusionar ni publicar sobre la versión estable 1.0.228 sin pruebas reales y autorización explícita.

## Referencias técnicas
- LiteRT-LM Android: https://ai.google.dev/edge/litert-lm/android
- Modelo y manifiesto: https://huggingface.co/litert-community/Qwen3.5-0.8B
- LiteRT-LM releases: https://github.com/google-ai-edge/LiteRT-LM/releases
