# NEXO · Módulo CONTROL

CONTROL vive en su propia carpeta y se carga desde la interfaz principal dentro de un marco aislado.

## Estado actual

- El botón CONTROL abre este módulo.
- El módulo muestra únicamente su pantalla independiente.
- No ejecuta acciones ni modifica el chat, la voz, el avatar, la memoria o el historial.
- No existe todavía un receptor activo en NEXO; por lo tanto, las solicitudes futuras no producen acciones hoy.

## Contrato de comunicación reservado

Canal: `nexo.control.v1`

Solicitud CONTROL → NEXO:

```js
{
  channel: "nexo.control.v1",
  type: "control:request",
  action: "nombre.de.accion",
  payload: {}
}
```

Respuesta NEXO → CONTROL:

```js
{
  channel: "nexo.control.v1",
  type: "nexo:response",
  requestId: "identificador-opcional",
  ok: true,
  data: {}
}
```

La interfaz expone `window.ControlBridge.request(action, payload)` y `window.ControlBridge.onResponse(callback)`.

## Requisitos antes de conectar

Cuando se implemente la integración, NEXO deberá validar que el mensaje provenga de su iframe CONTROL (`event.source === controlFrame.contentWindow`), comprobar el canal y el esquema del mensaje, permitir solo acciones expresamente autorizadas y devolver respuestas con el mismo canal. No se debe aceptar una acción solo por recibir un mensaje.

Este contrato es una preparación técnica; no significa que CONTROL ya tenga acceso a NEXO.
