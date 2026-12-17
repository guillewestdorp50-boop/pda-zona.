# NEXO para Windows

Aplicación de escritorio independiente para Windows 10 (64 bits). No usa BlueStacks ni otro emulador.

## Aislamiento respecto de Android

- La app de Windows vive en `nexo-windows/`.
- El APK y el código Android de NEXO 1.0.213 no se modifican.
- La interfaz original `explorador/robot.html`, sus scripts y el modelo 3D se copian al paquete durante `prepare:renderer`; no se altera el origen.
- La memoria local se guarda en el perfil privado de NEXO para Windows. El respaldo JSON se puede importar desde la interfaz existente.

## Funciones de escritorio

- Ventana nativa de Windows mediante Electron/Chromium integrado.
- Persistencia local de la memoria y del historial.
- Importación del respaldo JSON desde el selector de archivos de NEXO.
- Exportación del respaldo y conversaciones a Documentos.
- Micrófono mediante MediaRecorder del navegador integrado.
- Voz de respuesta mediante las voces de texto a voz instaladas en Windows.
- Mismo servicio conversacional remoto configurado por la interfaz original.

## Diferencias conocidas respecto de Android

- CONTROL de TV depende de servicios nativos Android y no se declara compatible en Windows.
- La selección de voces usa las voces españolas instaladas en Windows.
- El modo privado `simulacro` sigue sujeto a la autorización del dispositivo original; esta instalación de Windows tiene un identificador propio y no hereda esa autorización.
- El actualizador APK Android se oculta en la versión Windows. Las actualizaciones de Windows se entregarán como instaladores separados.

## Desarrollo

Requiere Node.js 20 o posterior.

```powershell
cd nexo-windows
npm install
npm start
```

Para crear el instalador de Windows x64:

```powershell
npm run dist:win
```


## Estado del paquete

La compilación automatizada genera un instalador de prueba para Windows x64 en GitHub Actions. El instalador todavía requiere pruebas funcionales en una PC Windows real antes de declararse estable.

Compilación automatizada: runner Linux con Wine para generar el instalador NSIS de Windows x64, evitando la limitación de nombres de carpeta de Windows del repositorio.

El empaquetado NSIS se ejecuta bajo Xvfb para que Wine disponga de una pantalla virtual en CI.

La compilación final se realiza en un runner Windows real. El repositorio se clona en una carpeta llamada `source` para evitar que el punto final del nombre del repositorio rompa la ruta de Windows.
