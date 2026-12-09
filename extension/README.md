# Juntada para plataformas (extensión de Chrome)

Para mirar **Netflix, Prime Video, Disney+, Paramount+ o DGO** con amigos. Cada uno usa **su propia cuenta**
en su compu; la extensión solo sincroniza **play, pausa y saltos** usando las salas de Juntada.
No copia ni transmite el video, y no saltea la protección anticopia.

## Instalarla (versión de prueba, sin Chrome Web Store)

1. Descargá la carpeta `extension` (o el `.zip` y descomprimilo).
2. En Chrome abrí `chrome://extensions`.
3. Arriba a la derecha prendé **Modo de desarrollador**.
4. Tocá **Cargar descomprimida** y elegí la carpeta `extension`.
5. Fijala: ícono de rompecabezas → pin al lado de "Juntada para plataformas".

También anda en Edge, Brave y otros navegadores basados en Chrome. Cada persona de la juntada tiene que instalarla.

## Usarla

**Quien arma la juntada**
1. Abre el capítulo o película en la plataforma.
2. Toca el ícono de Juntada, pone su nombre y **Crear sala con este video**. El link de invitación queda copiado.
3. Lo manda por WhatsApp.

**Quien se suma**
1. Abre el link: entra a la sala de Juntada en la web y pone su nombre.
2. Toca **Abrir y sincronizar**: se abre el mismo capítulo en su cuenta y queda sincronizado.
   (O, si ya tiene el capítulo abierto: ícono de Juntada → pegar el link → **Unirme**.)

Arriba a la derecha del video aparece una pastilla "Juntada · sala · personas". Tocándola ves quién está, el chat
(es el mismo chat de la sala web) y el botón para salir.

## Cómo funciona

- `content.js` corre en la pestaña de la plataforma: encuentra el `<video>` (también dentro de *shadow DOM*,
  como en Disney+), escucha play/pausa/saltos y aplica los de los demás. Mismo protocolo que la web
  (`hello`/`snapshot`/`state`/`chat` con número de versión).
- En Netflix los saltos se hacen con su propio reproductor (`netflix-main.js`), porque cambiar
  `video.currentTime` a mano rompe su reproductor.
- `background.js` mantiene la conexión con Supabase Realtime (lee la URL y la clave pública desde
  `https://juntada-gray.vercel.app/config.js`). En "Avanzado" del popup se puede cambiar el servidor.
- Si alguien pasa al capítulo siguiente, la sala cambia de capítulo y a los demás les aparece un aviso con **Ir a ese video**.
