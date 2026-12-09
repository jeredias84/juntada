# Juntada

App web para ver videos sincronizados con amigos: creás una sala, compartís el link y todos ven lo mismo al mismo tiempo. Si alguien pausa, adelanta o pone otro video, le pasa a todos.

**Qué tiene esta primera versión**

- Salas con link propio (`/r/codigo`), sin cuentas: solo se pide un nombre.
- Videos de YouTube y links directos a archivos de video (`.mp4`, `.webm`).
- Play, pausa y saltos sincronizados; corrige solo si alguien se desfasa más de 1,5 s.
- Chat, lista de reproducción compartida (cuando termina un video sigue el próximo) y lista de gente conectada.
- Funciona en celular.

**Qué no hace (todavía)**

- Netflix, Disney+, etc. no se reproducen dentro de la página (tienen protección anticopia). Para eso está la **extensión de Chrome** en [`extension/`](extension/README.md): cada uno mira con su cuenta y Juntada sincroniza play, pausa y saltos.
- No hay anfitrión con permisos especiales: cualquiera en la sala controla el video.
- Las salas no se guardan: si se van todos, la sala queda vacía (el link sigue sirviendo para volver a juntarse).

## Cómo funciona

No hay servidor propio guardando el estado. Cada navegador tiene una copia del estado de la sala y los cambios viajan por un canal en tiempo real con un número de versión (gana el más nuevo). Cuando alguien entra, pide a los demás una foto del estado actual.

- **En Vercel** el canal en tiempo real es [Supabase Realtime](https://supabase.com/docs/guides/realtime) (Broadcast + Presence). No se usan tablas.
- **En tu compu** (para probar) el canal es un pequeño servidor Node con Socket.IO (`server.js`).

## Publicarla en Vercel + Supabase

1. **Supabase**: creá una cuenta gratis en supabase.com y un proyecto nuevo. En *Project Settings → API* copiá la **Project URL** y la clave **anon / publishable** (es pública por diseño; no uses la `service_role`).
2. **Vercel**: importá este repositorio (*Add New → Project*). No hace falta cambiar nada del framework: `vercel.json` ya indica qué hacer.
3. En el proyecto de Vercel, *Settings → Environment Variables*, agregá:
   - `SUPABASE_URL` = la Project URL
   - `SUPABASE_ANON_KEY` = la clave anon/publishable
   (también sirven los nombres `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` que te muestra Supabase)
4. Hacé *Redeploy*. Abrí la URL, creá una sala y abrila en otro navegador o en el celular para probar.

Nota: Supabase pausa los proyectos gratis que pasan una semana sin actividad; si pasa, se reactiva con un clic desde su panel.

## Probarla en tu compu

```bash
npm install
npm start
# abrir http://localhost:3000
```

En `localhost` también se aceptan links `http://` a videos, para pruebas.

## Archivos

- `public/index.html`, `public/styles.css`: pantallas y diseño.
- `public/app.js`: lógica de la sala, sincronización, chat y lista.
- `public/transport.js`: conexión en tiempo real (Supabase o Socket.IO).
- `scripts/build-config.js`: genera `public/config.js` con las variables de Vercel.
- `server.js`: servidor opcional para desarrollo local o para hosting tipo Render.
