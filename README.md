# Extensiones de Splurifai

El código fuente y los archivos firmados de las extensiones de Splurifai. Una extensión es un archivo `.splurifai`: se instala desde la app y sigue funcionando aunque esta página desaparezca.

## Extensiones

- **Bandcamp 1.1.2** · [código](bandcamp/) · [archivo](repository/bandcamp-1.1.2.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, disqueras, álbumes y canciones de Bandcamp pegando su enlace, y revisa los lanzamientos de un artista o una disquera. Solo funciona con enlaces directos: Bandcamp no tiene una API para buscar. Lee sus páginas públicas, sin cuenta. No da archivos para escuchar o descargar.
- **Deezer 1.6.1** · [código](deezer/) · [archivo](repository/deezer-1.6.1.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, álbumes y canciones de Deezer, busca en su catálogo, revisa los lanzamientos de un artista e importa los artistas, álbumes y canciones favoritos de un perfil público. Usa la API pública, sin cuenta. La disquera de un álbum entra solo con su nombre, porque Deezer no tiene páginas de disqueras. No da archivos para escuchar o descargar.
- **iTunes 1.0.2** · [código](itunes/) · [archivo](repository/itunes-1.0.2.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza, cura y busca artistas, álbumes y canciones de Apple Music y del iTunes Store, y revisa los lanzamientos de un artista. Usa la API pública de iTunes, sin cuenta. La discografía de un artista trae hasta sus 200 lanzamientos más recientes, y uno en el que sale de invitado solo se cura si Apple lo acredita en alguna de sus canciones. Los álbumes no traen disquera: Apple solo da su copyright. No da archivos para escuchar o descargar.
- **Archivos locales 1.5.0** · [código](local-files/) · [archivo](repository/local-files-1.5.0.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza las canciones de tu catálogo con los archivos de música de las carpetas que le des: los reconoce por sus etiquetas (MP3, AAC, FLAC, Ogg, Opus, M4A, WAV y AIFF) o, sin ellas, por su nombre, e importa las canciones que haya en ellas. No contacta ningún sitio y tus archivos no salen del dispositivo.
- **MusicBrainz 1.6.1** · [código](musicbrainz/) · [archivo](repository/musicbrainz-1.6.1.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, álbumes, canciones y disqueras de MusicBrainz, busca en su catálogo, revisa los lanzamientos oficiales de artistas y disqueras y encuentra la disquera de un álbum por su código de barras. Usa la API pública, sin cuenta, a una petición por segundo. Las portadas vienen de Cover Art Archive, que las sirve desde los servidores del Internet Archive; en la búsqueda se piden solo las que se ven y un resultado sin portada muestra su ícono. No incluye imágenes de artistas ni de disqueras, solo de álbumes y sencillos. No da archivos para escuchar o descargar.
- **ok.ru 1.1.1** · [código](okru/) · [archivo](repository/okru-1.1.1.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, álbumes y canciones de la música de ok.ru pegando su enlace, y revisa los lanzamientos de un artista. Solo funciona con enlaces directos: ok.ru no tiene una API para buscar. Lee sus páginas públicas, sin cuenta. Las canciones sueltas de un artista entran cada una como un sencillo con esa sola canción y sin fecha, porque ok.ru no la publica. No trae disqueras ni da archivos para escuchar o descargar.
- **SoundCloud 1.2.0** · [código](soundcloud/) · [archivo](repository/soundcloud-1.2.0.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, álbumes y canciones de SoundCloud pegando su enlace, también el corto de on.soundcloud.com. Solo funciona con enlaces directos: lee sus páginas públicas, sin cuenta, así que no busca ni trae la discografía de un artista. Cada cuenta de SoundCloud entra como artista, y un álbum solo se cura si su página trae todas sus canciones (hasta 5); uno más largo o una lista de reproducción se agregan canción por canción. Si pegas la llave de la web y tu sesión, al descargar una canción con enlace de SoundCloud baja el archivo que el artista ofrece para descargar; nunca se usa para escuchar en streaming. En la lista de fuentes de una canción solo lee su página pública para saber si el artista activó la descarga, sin gastar una descarga.
- **Spotify 1.9.0** · [código](spotify/) · [archivo](repository/spotify-1.9.0.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza artistas, álbumes y canciones de Spotify, busca en su catálogo, revisa los lanzamientos de un artista e importa los artistas que sigues y los álbumes y canciones que guardaste. Necesita tu cuenta de Spotify y una app tuya en developer.spotify.com; sin ellas, importa tu biblioteca desde YourLibrary.json de la exportación de datos de tu cuenta. Los álbumes no traen disquera: Spotify ya no la da a las apps en modo de desarrollo. No da archivos para escuchar o descargar.
- **Tidal 1.0.1** · [código](tidal/) · [archivo](repository/tidal-1.0.1.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza, cura y busca artistas, álbumes y canciones de Tidal, y revisa todos los lanzamientos de un artista. Usa la API oficial de Tidal con una app tuya en developer.tidal.com, que se crea con una cuenta gratis de Tidal. Los álbumes no traen disquera. No da archivos para escuchar o descargar.
- **YouTube 1.0.0** · [código](youtube/) · [archivo](repository/youtube-1.0.0.splurifai) · firmante `9b631e404fc58a75a4ec08e7663c7dd0bb575f70f530a34a89b5e066ab620a97`
  Enlaza, cura y busca artistas, álbumes y canciones de YouTube y YouTube Music, y revisa todos los lanzamientos de un artista. Lee lo mismo que muestra la web de YouTube Music, sin cuenta. Un video oficial se enlaza con su canción de YouTube Music; un video que no es canción (un set, un en vivo, una subida de otro canal) entra como canción de su canal, en un sencillo con esa sola canción. No trae disqueras ni da archivos para escuchar o descargar.

## Instalar

1. Descarga el archivo `.splurifai` de la extensión.
2. En Splurifai, abre Biblioteca → Ajustes → Extensiones → «Instalar desde archivo» y elige el archivo.
3. Antes de instalar, la app muestra los sitios que contacta la extensión, la huella de su firmante y la dirección de este código. Solo instala extensiones de usuarios en los que confíes y revisa que el código no sea malicioso.

Cada extensión corre en su propio proceso, sin red ni archivos: la app hace por ella las peticiones, solo a los sitios que declara su manifiesto, y solo le deja leer las carpetas que le des a una que las pide.

Para recibir las versiones nuevas sin descargarlas a mano, en Extensiones usa «Agregar repositorio» con esta dirección:

```
https://raw.githubusercontent.com/eddxcr20/splurifai-extensions/main/repository/index.json
```

Una versión nueva solo se instala si viene firmada con la misma llave, y la app la muestra antes de instalarla.

## Verificar un archivo

Cada archivo lleva la llave pública de su firmante y una firma Ed25519 sobre su contenido exacto: el manifiesto y el código. Con Node.js 18 o más nuevo, sin instalar nada:

```sh
node tools/verify.mjs repository/<archivo>.splurifai <carpeta de la extensión>
```

Comprueba la firma, muestra el firmante, los sitios y la dirección del código, y que el manifiesto y el código del archivo son exactamente los de la carpeta. Si algo no coincide, termina con error y dice qué.

## Si una llave se compromete

El firmante publica en `repository/index.json` una declaración de revocación firmada con esa misma llave. La app la aplica al leer el repositorio y la pasa a tus otros dispositivos y a tus amigos: lo firmado con esa llave deja de usarse al instante, aunque ya esté instalado.

## Licencia

El código de las extensiones y el verificador se publican bajo la GNU General Public License v3.0: ver [`LICENSE`](LICENSE).
