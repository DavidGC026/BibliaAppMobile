# BibliaAPP para Android

La entrega de distribución directa es 4.7.1, código 66. Conserva la identidad de 4.5.2. Al abrir la aplicación con red se pueden corregir las referencias divididas que ya estén guardadas. Las versiones nuevas del servidor y el cliente comprueban el permiso de descarga.

La búsqueda sin conexión acepta frases con o sin tilde y conserva la ortografía de la edición al leer y copiar.

En **Notas** puedes capturar una idea, usar cinco plantillas y buscar entre libretas. El editor incluye listas de tareas, índice y búsqueda con reemplazo. **Insertar → Word** añade un DOCX al final y el menú superior permite exportarlo.

Al volver de **Continuar con Google**, la pantalla de acceso espera a que se confirme la sesión. El destino es Inicio o la invitación de grupo pendiente. Si cancelas, puedes volver a intentarlo desde el mismo formulario.

## Preparación

El [repositorio unificado](https://github.com/DavidGC026/bibliaapp-multiplataforma) contiene la web, los recursos compartidos y ambos clientes. Para trabajar con los repositorios separados, clona este cliente como `mobile/` en la raíz de [BibliaAPP web](https://github.com/DavidGC026/BIbliaAPP). Mantén los enlaces a los recursos de la carpeta común `assets/`.

Desde la raíz del proyecto, usando Node.js 24, ejecuta estos comandos.

```bash
npm ci
cd mobile
npm ci
npm run check
npm run start
```

Para reproducir el APK en un entorno con el SDK, el proyecto nativo y la firma privada ya instalados, ejecuta `npm run check:native:dvg` y `npm run build:android:dvg`. Las claves quedan fuera de Git. La guía de Android está en `docs-mobile/13-build-apk-release.md` del repositorio principal.

## Comprobación rápida

1. Actualiza sin desinstalar y abre Juan 12:36 en RVR1960 con conexión. Desactiva la red y vuelve a abrir el pasaje. Deben aparecer las dos partes bajo el número 36.
2. Busca Salmos 119 en la edición descargada y comprueba que llega al versículo 176.
3. Inicia una lectura en voz alta. Pausa, cambia de versículo y cierra el panel. La reproducción debe detenerse.
