# NEXO — motor local gratuito (propuesta técnica)

## Objetivo
Eliminar la dependencia obligatoria de cuotas de inferencia de Cloudflare para las conversaciones de NEXO. El modo local no debe pagar por consulta, no debe tener cuota diaria y debe poder seguir funcionando sin conexión una vez descargado el modelo.

## Estado
Esta rama es un trabajo experimental. No cambia la rama estable ni publica APK. No se declara implementado el motor local todavía.

## Hallazgos verificados en el código actual
- La aplicación Android carga `robot.html` desde `WebViewAssetLoader` y empaqueta `index.html`, `robot.html`, `nexo-motion.js`, `nexo-pets.js`, Three.js, modelos y CONTROL desde `explorador/`.
- La aplicación usa Android minSdk 24 y actualmente no integra un runtime de inferencia local.
- La lógica de chat y voz vive en el cliente web y hoy depende del Worker remoto; el Worker consume Workers AI para chat, ASR, memoria y algunas decisiones de CONTROL.
- La versión estable de referencia es 1.0.228. No modificarla desde esta rama.

## Arquitectura propuesta
1. Incorporar un runtime Android nativo basado en llama.cpp (JNI/NDK), usando un modelo instruct pequeño, cuantizado y con licencia redistribuible.
2. Descargar el modelo bajo demanda desde una fuente oficial y verificable, con tamaño, SHA-256, espacio libre y cancelación visibles. No incluir un modelo de varios GB dentro del APK.
3. Guardar el modelo en almacenamiento privado de la app y ejecutar inferencia en el propio dispositivo. Tras descargarlo, la conversación básica debe poder funcionar sin red y sin cuotas de API.
4. Crear un puente nativo asíncrono y acotado para el WebView; nunca bloquear el hilo UI. Emitir eventos de progreso, tokens, cancelación y errores.
5. Conservar Cloudflare como opción remota configurable, no como requisito para el modo local. No enviar conversaciones a un proveedor alternativo sin consentimiento explícito.
6. Mantener por separado el almacenamiento de memoria/historial ya existente. No resetear ni migrar destructivamente memorias.
7. Preservar literalmente los disparadores y comportamiento de `simulacro` y `fin del simulacro`, comandos de Chispa, CONTROL/TV, voz, respaldos, actualizador y avatar.

## Selección adaptativa
No asumir que todos los teléfonos pueden ejecutar el mismo modelo. Antes de habilitarlo, consultar RAM disponible, ABI/CPU, almacenamiento libre y capacidades térmicas. Seleccionar un modelo cuantizado de menor tamaño solo si supera pruebas de calidad y estabilidad; si no, informar claramente que ese dispositivo no soporta el modo local en condiciones aceptables. No prometer compatibilidad universal.

## Requisitos para aceptar la implementación
- Prueba en dispositivos Android de gama baja y media, incluyendo dispositivos con 3–4 GB de RAM.
- Conversación local completa sin red después de descargar el modelo.
- Prueba prolongada para detectar cierres, OOM, calentamiento excesivo y degradación.
- Pruebas de regresión para memoria/historial, voz, Chispa, CONTROL/TV, respaldos y comandos protegidos.
- Indicador visible de «modelo local listo / descargando / generando / no compatible»; nunca spinner infinito.
- APK de prueba separada; solo publicar en estable tras CI, pruebas reales y autorización de integración final.

## Límite importante
«Ilimitado y gratis» significa que el proveedor no cobra ni impone cuota por inferencia. No significa recursos infinitos: cada teléfono aporta su CPU, RAM, batería y almacenamiento. La descarga inicial del modelo requiere conexión y datos; el uso local posterior no consume cuota de IA.
