# Respaldo de referencia — NEXO Android 1.0.238 (Chispa estable)

Fecha de referencia: 2026-12-17  
Estado confirmado por el usuario: NEXO 1.0.238 instalado en los dos teléfonos; Chispa carga y funciona correctamente en ambos.

## Punto exacto de recuperación

- Rama de trabajo que se publicó: `exploradores-robot-lab`
- Commit de referencia: `26efc95a9ab56cb1922c7e89db88b84d5604c56f`
- Pull request: #105 — https://github.com/guillewestdorp50-boop/pda-zona./pull/105
- Rama de respaldo creada desde ese commit: `backup/nexo-android-1.0.238-chispa-ok-2026-12-17`
- Versión Android: `1.0.238` (versionCode 239)
- APK publicado: https://github.com/guillewestdorp50-boop/pda-zona./releases/download/exploradores-v1.0.238-r2/Exploradores-NEXO-1.0.238.apk
- SHA-256 del APK publicado: `9b9d7c658127a20d1ea977f7a940275d8d241f7259f3dc1f89f5a34008bfd515`
- Ejecución de publicación: https://github.com/guillewestdorp50-boop/pda-zona./actions/runs/50164622483 (compilación, verificación de firma, publicación y actualización del catálogo completadas correctamente).

## Qué contiene este punto estable

1. Se conserva el cargador habitual del modelo de Chispa.
2. Si la carga habitual falla, el cargador intenta el Beagle GLB empaquetado dentro de la aplicación: `assets/models/chispa-beagle.glb`.
3. El modelo empaquetado se obtiene desde la fuente original configurada en Gradle y se valida antes de copiarse a los assets.
4. La ruta de respaldo comprueba los clips de animación esperados: Idle, Walk, Trot, Run, Sit y Bark.
5. Si la carga habitual funciona, no se sustituye por el modelo empaquetado: se mantiene el comportamiento que ya estaba funcionando.

## Alcance y protecciones

- El cambio de esta entrega se limitó a la carga y disponibilidad local del modelo de Chispa y a la publicación Android.
- No se modificaron intencionalmente el código del chat, la identidad de usuarios ni la memoria de NEXO.
- La protección de Chispa se basa en que la carga habitual tenga éxito; no es una verificación independiente de identidad del usuario.
- La confirmación de funcionamiento en ambos teléfonos es una prueba de uso reportada por el usuario, no una prueba automatizada de todos los dispositivos.

## Cómo usar este respaldo si una actualización rompe algo

1. No sobrescribir ni borrar esta rama de respaldo.
2. Registrar versión instalada, teléfono afectado, hora aproximada, mensaje exacto y si falla en uno o en ambos dispositivos.
3. Comparar el commit de la versión que falla con este punto de referencia; revisar primero los archivos realmente modificados entre ambos.
4. Si falla Chispa, revisar especialmente `explorador/nexo-pets.js`, `explorador/android/app/build.gradle` y la presencia del asset empaquetado. Comprobar si falla la carga remota, la alternativa local o la reproducción de clips.
5. Si falla el chat, no asumir que Chispa lo causó. Comparar por separado los archivos del chat, sus rutas de red, configuración y servicios externos entre la última versión buena y la versión defectuosa. Conservar los logs de consola/Android y el error exacto antes de tocar código.
6. Reproducir el fallo primero en una rama de diagnóstico. No hacer cambios directos sobre esta rama de respaldo ni sobre el chat mientras se investiga Chispa.
7. Para volver al estado conocido, recuperar el commit `26efc95a9ab56cb1922c7e89db88b84d5604c56f` como base; no confundir restaurar código con restaurar servicios externos o credenciales.

## Qué no guarda este respaldo

Este punto guarda el código versionado y permite reconstruir el APK mediante el flujo de CI. No contiene secretos, claves privadas de firma, contraseñas, datos privados de usuarios, ni una copia de los servicios externos. Esos elementos deben mantenerse en sus almacenes seguros y respaldarse por separado, sin publicarlos en el repositorio.

## Regla de diagnóstico

Una falla futura no demuestra por sí sola qué componente la causó. Antes de reparar: identificar el primer cambio entre el último estado bueno y el malo, capturar el error, aislar el subsistema y probar una corrección mínima. Mantener intacta esta referencia funcional.
