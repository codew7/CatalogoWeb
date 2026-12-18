# CatalogoWeb

Sitio estático (home-point.com.ar) publicado en GitHub Pages. Los productos, precios y stock se leen de Google Sheets en cada carga; los pedidos se guardan en Firebase.

## Catálogos: editar siempre el RAW

| Fuente legible (editar esta) | Ofuscado (no editar) | Página que lo carga |
|---|---|---|
| `catalogoRAW.js` | `catalogo.js` | `catalogo.html`, `catalogoLocal.html` |
| `catalogoInteriorRAW.js` | `catalogoInterior.js` | `catalogoInterior.html` |

- Cada par tiene que contener el mismo código. El ofuscado se sobrescribe al regenerarlo, así que un cambio hecho ahí se pierde.
- Regenerar: `node scripts/ofuscar.mjs` (catálogo) o `node scripts/ofuscar.mjs interior`.
- El ofuscador no renombra los globales: los usan el HTML y `cms/catalogo-cms.js`. Usa semilla fija, por lo que el mismo RAW da siempre el mismo resultado.
- Los enlaces a `pedidos.html` del catálogo interior llevan `&o=int`, que identifica los pedidos del interior. No quitarlo.

## Columnas de la hoja

Rango `Lista!A2:S` (`config.js`); A = índice 0. El stock se lee con `getStockDe()`: vacío o texto cuenta como 0, y `parseInt` corta en los separadores de miles (`1.500` se lee como 1). Las reglas del panel (oculto / sin stock) tienen prioridad sobre la hoja.

- Catálogo interior: **columna R (17), PROVISORIO desde el 18/12/2026**. La habitual es la K (10). Para volver atrás: `COLUMNA_STOCK = 10` en `catalogoInteriorRAW.js`, borrar la nota provisoria de ese archivo y esta, y regenerar.
- Catálogo común: columna K (10).

Otras columnas en el interior: A categoría, B imágenes, C código, D nombre, E oferta interior, G valor consumidor, M fecha (orden), O descripción, P tamaño.

## Antes de publicar: versiones y caché

GitHub Pages indica guardar los archivos 10 minutos. Para que los dispositivos no usen copias viejas:

1. Si cambiaron imágenes: `scripts/Subir version imagenes.bat` (sube `CACHE_VERSION`). Va primero, porque modifica los `.js`.
2. Siempre que cambie un `.js` o `.css`: `scripts/Subir version archivos.bat`. Regenera los dos ofuscados y pone `?v=fecha-hora` en los `.js` y `.css` propios de `catalogo.html`, `catalogoInterior.html`, `catalogoLocal.html` y `pedidos.html`.
3. Commit y push.

- Los `.bat` terminan con `pause`; sin interacción, usar `node scripts/subir-version-imagenes.mjs` y `node scripts/subir-version-archivos.mjs`.
- No editar los `?v=` a mano. Para incluir otra página, agregarla a `PAGINAS` en `scripts/subir-version-archivos.mjs`.
- No usar Firebase para controlar versiones: se busca evitar consumo extra.
