# Auditoría histórica de NEXO
## Registro de errores, correcciones, factores técnicos y prevención
**Corte documental:** 12 de diciembre de 2026  
**Repositorio:** `guillewestdorp50-boop/pda-zona.` · **Rama:** `exploradores-robot-lab`

> **Alcance y honestidad documental.** Esta auditoría reconstruye la historia identificable de NEXO desde su separación como aplicación independiente (serie 1.0.54–1.0.55, 4/12/2026) hasta 1.0.214-r2 (12/12/2026), usando el historial disponible, commits y registros de trabajo. No es todavía una auditoría forense de cada diff, log y dispositivo. Cuando una causa no está demostrada se describe como factor técnico probable o lección preventiva, no como causa raíz probada. Un commit demuestra que se registró un cambio, no que el fallo quedó resuelto en todos los dispositivos.

## 1. Fundación, conexión y entrada

1. **Puente Android / salida nativa.** Medicina: correcciones al puente nativo de salida, cierre y saltos de línea. Factor: la interfaz web y Android ejecutan responsabilidades distintas. Lección: probar cada acción desde la UI hasta el efecto nativo, incluidos caracteres especiales y cierre.
2. **Conexión del núcleo conversacional.** Medicina: API dedicada y conexión de la interfaz al servicio. Factor: UI, backend y proveedor pueden fallar por separado. Lección: diagnosticar por capas: interfaz, puente, servidor, proveedor y red.
3. **Reconocimiento de voz.** Medicina: reconocimiento nativo en español, permisos de micrófono y visibilidad del servicio Android. Factor: depende de permisos y servicios del sistema, no solo del botón. Lección: verificar permiso, motor, captura, transcripción y entrega por separado.
4. **Actualizador interno.** Medicina: puente de actualización, descarga de APK y proveedor seguro de instalación. Factor: Android requiere gestión específica de archivos, permisos e instalación. Lección: probar consulta, descarga, integridad, instalador e instalación completa.

## 2. Actualizador: incidencias recurrentes

5. **Búsqueda/correspondencia de releases.** Medicina: correcciones a búsqueda, reconocimiento de assets y comparación semántica. Factor: versionName, tag y nombre del APK pueden diferir. Lección: normalizar versiones y validar el asset real.
6. **Consultas repetidas / límites de API.** Medicina: límites a consultas y pulsaciones repetidas; migración a manifiesto estático. Factor: las APIs públicas limitan solicitudes. Lección: catálogo controlado, caché y protección de concurrencia.
7. **Actualizador atascado.** Medicina: diagnósticos y recuperación de estados de descarga. Factor: operaciones asíncronas pueden quedar sin callback terminal. Lección: estados explícitos y liberación garantizada del botón.
8. **Descargas interrumpidas.** Medicina: recuperación y seguimiento de progreso. Factor: el sistema puede interrumpir o perder registros. Lección: reintentos seguros y recuperación sin duplicar instalaciones.
9. **Enlaces de APK incorrectos.** Medicina: búsqueda de assets oficiales y URL binaria correcta. Factor: página de release y enlace del archivo no son equivalentes. Lección: comprobar URL final, HTTP, tamaño y nombre.
10. **Estado de versión incorrecto.** Medicina: corrección de callback y estado «al día». Factor: versión instalada y publicada pueden tener formatos distintos. Lección: derivar el estado de datos reales del dispositivo y manifiesto.
11. **Revisión nueva con el mismo nombre visible.** Medicina: comparación por versionCode aun cuando versionName coincide. Factor: Android ordena instalaciones mediante código interno. Lección: mantener nombre visible y aumentar código interno para cada revisión instalable.

## 3. Robot 3D: modelo, identidad y animación

12. **Carga del modelo original.** Medicina: incorporación a assets del APK y WebViewAssetLoader. Factor: rutas locales en WebView difieren del navegador de escritorio. Lección: validar recursos dentro del APK.
13. **Visor 3D sin inicialización.** Medicina: retiro de una comprobación SRI bloqueante y corrección del orden de módulos/import map. Factor: dependencias deben estar disponibles antes de inicializar escena. Lección: controlar secuencia y registrar errores.
14. **Giro automático no deseado.** Medicina: eliminación de rotación automática y orientación frontal fija. Factor: rotación global interfería con la pose de reposo. Lección: separar orientación del cuerpo y mirada.
15. **Pose/articulación incorrecta.** Medicina: ajustes del rig articulado y pose neutral. Factor: jerarquía y ejes pueden no coincidir con supuestos del controlador. Lección: inspeccionar huesos, ejes y pose antes de animar.
16. **Movimiento articulado inconsistente.** Medicina: rig articulado y conexión de controles de mirada/habla. Factor: mover la malla no equivale a animar articulaciones. Lección: separar malla, huesos, expresiones y sincronización.
17. **Referencias de animación/mirada.** Medicina: corrección de inicialización y conexión del motor. Factor: loops requieren referencias válidas y orden de creación correcto. Lección: validar referencias y ciclo de vida.
18. **Mirada/ojos fuera de límites.** Medicina: ajuste de objetivos y límites de mirada. Factor: cálculo hacia un objetivo puede exceder rango natural. Lección: limitar amplitud y probar posiciones extremas.
19. **Pérdida de identidad visual.** Medicina: restauración y fijación del Friendly Robot original. Factor: reemplazar recursos sin respaldo puede sustituir identidad. Lección: proteger assets y versiones base; no reemplazar sin autorización.

## 4. Voz, grabación y conversación

20. **Dictado cortado prematuramente.** Medicina: pruebas de tiempos de silencio y evolución hacia control por pulsar/deslizar. Factor: pausa natural confundida con final. Lección: no depender solo del silencio.
21. **Temporizadores de silencio bloqueados.** Medicina: abandono de temporizadores automáticos prolongados. Factor: aumentar duración no corrige una máquina de estados defectuosa. Lección: estados explícitos, control del usuario y cancelación recuperable.
22. **Gestos del botón interferidos por WebView.** Medicina: ajustes de pulsación y controles contextuales. Factor: WebView interpreta gestos como selección o menú. Lección: probar eventos táctiles reales en Android.
23. **Voz y texto con contexto distinto.** Medicina: núcleo común de chat/voz con historial y memoria. Factor: caminos separados pueden omitir contexto. Lección: construir contexto compartido.
24. **Burbujas o mensajes duplicados.** Medicina: corrección del ciclo de generación/actualización. Factor: callbacks concurrentes pueden procesar dos veces. Lección: ID único e idempotencia por mensaje.
25. **Reproducción/TTS inconsistente.** Medicina: ajustes de motor y callbacks. Factor: síntesis y reproducción son estados distintos. Lección: gestionar inicialización, reproducción, pausa, error y finalización separadamente.
26. **Boca sin sincronía con audio.** Medicina: conexión de animación facial con reproducción. Factor: texto generado no confirma audio activo. Lección: sincronizar con eventos reales de audio.
27. **Selector no refleja voz efectiva.** Medicina: descubrimiento y selección de motores/voces. Factor: opción visual puede no ser motor activo. Lección: verificar mediante prueba audible y estado efectivo.

## 5. Chispa y PETS

28. **Carga del modelo de Chispa.** Medicina: ajustes de carga, recursos y escena. Factor: recursos externos, CORS y WebView pueden interferir. Lección: separar red, CORS, descarga, parseo y renderizado.
29. **Pose/orientación inicial incorrecta.** Medicina: correcciones de postura y orientación de reposo. Factor: pose original puede diferir de la deseada. Lección: validar pose neutral antes de locomoción.
30. **Deformación de patas.** Medicina: ajustes de rig, raíz y articulaciones. Factor: malla, pesos y huesos deben compartir transformaciones coherentes. Lección: inspeccionar jerarquía, pesos y escala.
31. **Patas duplicadas/restos rígidos.** Medicina: separación de componentes y revisión de geometrías superpuestas. Factor: geometría original puede solaparse con rig nuevo. Lección: auditar malla y submallas antes de rigging.
32. **Rig cuadrúpedo incompleto.** Medicina: corrección de identificación y asignación de cuatro patas. Factor: retargeting depende de mapear huesos correctamente. Lección: verificar cada asignación y raíz.
33. **Botón PETS dependiente de escena.** Medicina: desacoplar botón de carga visual. Factor: fallo de renderizado afectaba navegación. Lección: controles funcionales no deben depender de recursos visuales.
34. **PETS incompatible con inicialización WebView.** Medicina: ajuste del orden de shims y módulos. Factor: WebView puede requerir secuencia distinta. Lección: probar en el WebView objetivo.
35. **Regresiones de Chispa durante cambios.** Medicina: recuperación de bases y recursos estables. Factor: cambios simultáneos en rig complejo dificultan aislar fallos. Lección: cambios pequeños, pruebas y rollback.

## 6. Memoria, lenguaje y comportamiento

36. **Nombre repetido en bienvenida.** Medicina: ajuste de bienvenida y persistencia para no preguntar de nuevo. Factor: no distinguir instalación nueva de sesión conocida. Lección: persistir estado de bienvenida y probar reinicio.
37. **Recuperación de memoria inconsistente.** Medicina: persistencia, resumen y recuperación de contexto. Factor: guardar no garantiza recuperar ni inyectar al contexto. Lección: probar guardar, cerrar, abrir, recuperar y usar.
38. **Reglas de lenguaje aplicadas solo a una salida.** Medicina: controles extendidos a respuestas, transcripciones y caminos alternativos. Factor: contenido sale por varios canales. Lección: aplicar reglas coherentes en texto, voz y persistencia.
39. **Comandos coloquiales no reconocidos.** Medicina: normalización e interpretación de expresiones. Factor: coincidencia literal no cubre variantes. Lección: reconocer intención, preservando disparadores que deben ser exactos, como `simulacro` y `fin del simulacro`.

## 7. CONTROL y dispositivos externos

40. **Sintaxis/descubrimiento LAN.** Medicina: correcciones de escapes Java y sintaxis. Factor: errores de formato impiden compilar antes de ejecutar. Lección: compilar módulos aislados.
41. **TLS y puente Java/Kotlin.** Medicina: correcciones de compatibilidad criptográfica, métodos y puente. Factor: protocolos y firmas deben coincidir exactamente. Lección: validar certificados, interfaces y tipos de retorno.
42. **Acciones no soportadas por el televisor.** Medicina: negociación de capacidades y bloqueo de acciones no disponibles. Factor: dispositivos no comparten todas las funciones. Lección: negociar y confirmar antes de anunciar éxito.
43. **Sesión antes de negociar capacidades.** Medicina: reordenar inicialización para negociar primero. Factor: se intentaba usar una sesión antes de conocer capacidades. Lección: respetar secuencia de conexión, negociación y ejecución.

## 8. Registro, sincronización e infraestructura

44. **Registro de cuentas incompleto.** Medicina: registro recuperable/atómico y diagnóstico por etapas. Factor: falla intermedia puede dejar datos parciales. Lección: atomicidad, validación y recuperación.
45. **Decodificación/uso de PBKDF2.** Medicina: aislamiento de decodificación y ajustes a límites de ejecución. Factor: datos criptográficos y recursos del entorno requieren formatos exactos. Lección: probar entrada, decodificación, límites y verificación.
46. **Ciclo de sincronización/recarga.** Medicina: corrección del orden de datos y protección contra reinicios repetidos. Factor: cambios de estado pueden volver a disparar sincronización. Lección: sincronización idempotente, guardas y pruebas de regresión.
47. **HTTP 429 de Maven Central.** Medicina: espejo de Maven Central en Gradle. Factor: límites externos de solicitudes. Lección: distinguir infraestructura de código y disponer de fuentes alternativas.

## 9. Compilación y publicación: controles transversales

- **SDK Android ausente/mal configurado:** corregir instalación y configuración del SDK en CI.
- **Conflictos Java/Kotlin:** alinear bytecode y contratos de tipos.
- **Descriptor OSGi duplicado de Bouncy Castle:** excluir descriptor conflictivo.
- **Compilaciones bloqueadas:** separar claves de concurrencia.
- **Manifiesto sin actualizar:** verificar publicación del APK y catálogo como pasos distintos.
- **Firma/asset sin verificar:** comprobar firma, tamaño y existencia antes de anunciar publicación.

Lección: compilación, firma, publicación, actualización del manifiesto, instalación y ejecución son etapas diferentes.

## 10. Revisión de referencia 1.0.214-r2

La release `exploradores-v1.0.214-r2` publicó el APK `Exploradores-NEXO-1.0.214.apk`; el manifiesto indicó versionName 1.0.214 y versionCode 215. El workflow #589 terminó exitosamente; se verificaron compilación, firma, publicación del APK y actualización del catálogo. Esto acredita la cadena de build/publicación, no la estabilidad de todas las funciones en todos los teléfonos. El usuario confirmó posteriormente que el problema del destello quedó solucionado.

- Release: https://github.com/guillewestdorp50-boop/pda-zona./releases/tag/exploradores-v1.0.214-r2
- Workflow: https://github.com/guillewestdorp50-boop/pda-zona./actions/runs/49007176770

## 11. Doce reglas permanentes de protección

1. No tocar módulos ajenos al incidente.
2. Identificar y preservar la última base estable.
3. Aislar voz, memoria, robot, Chispa, PETS, CONTROL y actualizador.
4. Probar en Android WebView real.
5. Controlar orden de inicialización y dependencias.
6. Evitar ciclos con idempotencia, guardas y estados terminales.
7. No confiar solo en estados visuales.
8. No afirmar acciones sin confirmación verificable.
9. Probar lenguaje natural sin alterar disparadores exactos protegidos.
10. Distinguir build, firma, publicación, instalación y uso real.
11. Agregar una prueba de regresión por incidente.
12. Proteger identidad, memoria, continuidad, recursos y versiones históricas; evitar cambios destructivos sin autorización.

## 12. Plantilla obligatoria para nuevos incidentes

- ID / fecha / versión afectada:
- Síntoma observable:
- Pasos para reproducir:
- Componente y archivos:
- Causa raíz: confirmada / probable / desconocida.
- Medicina aplicada y commit:
- Pruebas: unitarias / integración / CI / dispositivo.
- Resultado: corregido / mitigado / pendiente.
- Prueba de regresión:
- Rollback:

## 13. Conclusión

El patrón recurrente es la interacción entre componentes: una pieza puede funcionar aislada y fallar al coordinarse con otra. La prioridad debe ser diagnosticar interfaces entre módulos, secuencias de inicialización, estados asíncronos y persistencia antes de cambiar código.

Este archivo es una línea base histórica reconstruida. Para convertirlo en auditoría forense completa, cada ficha debe cotejarse con diff, logs, prueba reproducible y resultado en dispositivo. Se conserva deliberadamente la distinción entre hechos comprobados e hipótesis.

**Política de conservación:** mantener este Markdown en GitHub con historial de commits, el PDF en una copia independiente y una copia local descargada. Ningún soporte aislado puede prometer pérdida imposible; copias independientes y versionado reducen el riesgo.
