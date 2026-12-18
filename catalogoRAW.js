// Constants
const WHATSAPP_URL = "https://api.whatsapp.com/send/?phone=5491121891006";
const MARQUEE_TEXT = "💲&nbsp; Los valores publicados se encuentran ligados a la cotización del dólar del día &nbsp; 🛒🛍️ &nbsp; Visita nuestro Showroom y comprá sin requisitos minimos de compra &nbsp; 🚚 &nbsp; ENVÍOS A TODO EL PAÍS";
const VALOR_CONSUMIDOR = "6";
const VALOR_MAYORISTA = "13";
const CACHE_VERSION = "2.3"; // Incrementa este número cuando actualices imágenes
const PEDIDOS_VERSION = "20260316"; // Versión para forzar actualización de pedidos.html en navegadores

// Panel Catálogos HomePoint (cms/catalogo-cms.js): valor remoto con el actual como
// respaldo. Si el panel no publicó nada o el script no cargó, devuelve el default.
function cmsValor(ruta, porDefecto) {
    try { return window.HPCMS ? window.HPCMS.get(ruta, porDefecto) : porDefecto; } catch (e) { return porDefecto; }
}

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// Función helper para agregar versión a las URLs de imágenes (cache busting)
function getCacheBustedURL(url) {
    if (!url || url === 'no-disponible.png') return url;
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}v=${CACHE_VERSION}`;
}

// Función helper para leer el stock de un artículo (columna K, item[10])
// Devuelve 0 si no hay dato o no es un número válido.
function getStockDe(item) {
    if (item && reglaArticulo(item)) return 0; // panel: oculto o «sin stock» en este catálogo
    if (!item || item[10] === undefined || item[10] === null || String(item[10]).trim() === '') return 0;
    const n = parseInt(String(item[10]).trim(), 10);
    return isNaN(n) ? 0 : n;
}

// === Ofertas (columna J, item[9]) ===
// Un valor en la columna J marca al artículo como oferta: ese precio reemplaza al
// de lista (columna G) en la tarjeta. Solo lo muestra catalogo.html, que lleva
// data-ofertas="on" en <html>; catalogoLocal.html comparte este archivo y queda igual.
// La oferta vale únicamente retirando por el local y pagando en efectivo, así que en
// el carrito se cobra solo con entrega "retiro" (ver precioUnitarioCarrito).
// OFERTAS_HABILITADAS dice si esta página muestra ofertas. ofertasActivas() además
// consulta el Panel Catálogos HomePoint, que puede pausarlas (ofertas.pausadas / ofertas.hasta)
// sin tocar la hoja: se evalúa cada vez porque la configuración cambia en vivo.
const OFERTAS_HABILITADAS = document.documentElement.dataset.ofertas === 'on';
const COLUMNA_OFERTA = 9;

function ofertasActivas() {
    if (!OFERTAS_HABILITADAS) return false;
    try {
        return !(window.HPCMS && typeof window.HPCMS.ofertasPausadas === 'function' && window.HPCMS.ofertasPausadas());
    } catch (e) { return true; }
}

// Textos de las ofertas que arma este archivo (los del HTML los aplica el CMS)
function textoOferta(clave, porDefecto) {
    return String(cmsValor('textos.' + clave, porDefecto)).trim() || porDefecto;
}

function escaparHTML(s) {
    const d = document.createElement('div');
    d.textContent = s == null ? '' : String(s);
    return d.innerHTML;
}

// Montos tal como vienen de la hoja ("11,210", "$ 11.210", "11210").
// Si los separadores solo agrupan de a tres dígitos se toman como miles (con
// coma o con punto); si no, se sigue la convención del resto del archivo, que
// descarta todo lo que no sea dígito, punto o signo.
function parsearMonto(valor) {
    const limpio = String(valor ?? '').replace(/[^0-9.,-]+/g, '');
    if (/^-?\d{1,3}([.,]\d{3})+$/.test(limpio)) return parseFloat(limpio.replace(/[.,]/g, '')) || 0;
    // Formato argentino con decimales: 8.900,50
    if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(limpio)) return parseFloat(limpio.replace(/\./g, '').replace(',', '.')) || 0;
    return parseFloat(limpio.replace(/,/g, '')) || 0;
}

function formatearMiles(n) {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Devuelve los datos de la oferta del artículo, o null si no tiene o están pausadas.
function getOferta(item) {
    return ofertasActivas() ? leerOferta(item) : null;
}

// Precio de oferta (formateado) a guardar en el carrito. Se guarda aunque las
// ofertas estén pausadas: así, al reanudarlas, el carrito vuelve a cobrarlo solo.
function precioOfertaDe(item) {
    const o = OFERTAS_HABILITADAS ? leerOferta(item) : null;
    return o ? formatearMiles(o.oferta) : null;
}

// Oferta cargada en la hoja, sin mirar si están pausadas.
function leerOferta(item) {
    if (!item) return null;
    const crudo = item[COLUMNA_OFERTA];
    if (crudo === undefined || crudo === null || String(crudo).trim() === '') return null;
    const oferta = parsearMonto(crudo);
    if (oferta <= 0) return null;
    const lista = parsearMonto(item[6]);
    const ahorroPct = lista > oferta ? Math.round((1 - oferta / lista) * 100) : 0;
    return { oferta, lista, ahorroPct };
}

// Precio unitario que suma el carrito: el de oferta solo con retiro en el local.
// Con envío (o en modo edición, que siempre es un envío) rige el precio de lista,
// y como el 10% de descuento corre solo en envíos, las dos cosas nunca se acumulan.
function ofertaAplicadaEnCarrito(cartItem) {
    return ofertasActivas() && !modoEdicion && tipoEntrega === 'retiro'
        && !!cartItem && parsearMonto(cartItem.precioOferta) > 0;
}

function precioUnitarioCarrito(cartItem) {
    if (ofertaAplicadaEnCarrito(cartItem)) return parsearMonto(cartItem.precioOferta);
    return parseFloat(String(cartItem.precio).replace(/[^0-9.-]+/g, '')) || 0;
}

// Función helper para determinar etiqueta de stock según precio
function getStockLabel(stock, precio) {
    const p = parseInt(String(precio).replace(/[^0-9]/g, ''), 10) || 0;
    const umbral = p >= 30000 ? 5 : 15;
    if (isNaN(stock) || stock <= 0) return { label: '✗ Sin stock',     color: '#ff9800' };
    if (stock <= umbral)            return { label: '⚠ Pocas unidades', color: '#ffeb3b' };
    return                                 { label: '✓ Disponible',     color: '#4CAF50' };
}

// Carousel functionality
document.addEventListener('DOMContentLoaded', function() {
    const carouselImages = document.getElementById('carousel-images');
    const slides = carouselImages ? carouselImages.querySelectorAll('.carousel-slide') : [];
    let currentIndex = 0;

    function updateCarousel() {
        if (carouselImages && slides.length > 0) {
            const offset = -currentIndex * 100;
            carouselImages.style.transform = `translateX(${offset}%)`;
        }
    }

    if (slides.length > 0) {
        setInterval(() => {
            currentIndex = (currentIndex + 1) % slides.length;
            updateCarousel();
        }, 5000); // Cambiar imagen cada 5 segundos
    }
});

// Main application variables
const ITEMS_PER_PAGE = 30;

// === Reglas de artículos (Panel Catálogos HomePoint → Ocultar artículos) ===
// El panel puede ocultar artículos o categorías en este catálogo, o mostrarlos
// "sin stock" aunque la hoja tenga. La regla la resuelve cms/catalogo-cms.js
// (HPCMS.reglaArticulo) y se aplica en dos lugares:
//   · productos = productosHoja sin los ocultos (grilla, búsqueda, categorías, vitrina)
//   · getStockDe() devuelve 0 para ocultos y "sin stock", así también los frena
//     validarStockCarrito(), que relee la hoja al enviar el pedido.
// Sin panel (o sin reglas) todo queda como antes.
function reglaArticulo(item) {
    try {
        return window.HPCMS && typeof window.HPCMS.reglaArticulo === 'function' ? window.HPCMS.reglaArticulo(item) : null;
    } catch (e) { return null; }
}

function articuloOculto(item) {
    return reglaArticulo(item) === 'ocultar';
}

let productosHoja = [];           // filas válidas de la hoja, antes de aplicar las reglas
let aplicarFiltrosGlobal = null;  // aplicarFiltros() vive dentro de la carga de productos
let _redibujoSilencioso = false;  // redibujo por cambio del panel: sin mover el scroll

let productos = [];
let datosFiltrados = []; // Variable para mantener los datos filtrados actuales
let currentPage = 1;
let carrito = [];
let currentLightboxImages = [];
let currentImageIndex = 0;
let datosExtraCliente = {}; // Datos del cliente para el pedido
let itemsOriginalesPedido = []; // Snapshot de los items originales del pedido (modo edición)
// 'envio' | 'retiro' - se elige al agregar el primer artículo al carrito y bifurca el flujo del checkout.
// En Firebase no se registra: solo se guardan pedidos de envío (los de retiro van por WhatsApp).
let tipoEntrega = '';

const TIPO_ENTREGA_STORAGE_KEY = 'tipoEntregaMayorista';

// Sucursales donde se puede retirar: a cada una le llega su pedido a su propio WhatsApp.
const SUCURSALES_RETIRO = {
    munro: { nombre: 'Munro', whatsappUrl: WHATSAPP_URL, telefono: '+54 9 11 2189-1006' },
    caseros: { nombre: 'Caseros', whatsappUrl: 'https://api.whatsapp.com/send/?phone=5491124038349', telefono: '+54 9 11 2403-8349' }
};
const SUCURSAL_RETIRO_STORAGE_KEY = 'sucursalRetiroMayorista';
// Va aparte de tipoEntrega, que sigue valiendo 'envio' | 'retiro'. Sólo tiene efecto en los retiros.
let sucursalRetiro = 'munro';

// Munro es el valor por defecto: carritos guardados antes de sumar Caseros y
// páginas cuyas tarjetas no indican sucursal (catalogoLocal.html).
function normalizarSucursalRetiro(valor) {
    return Object.prototype.hasOwnProperty.call(SUCURSALES_RETIRO, valor) ? valor : 'munro';
}

function datosSucursalRetiro() {
    const base = SUCURSALES_RETIRO[sucursalRetiro];
    // El número de cada sucursal se puede cambiar desde el Panel Catálogos HomePoint
    const numero = String(cmsValor('contacto.whatsapp.' + sucursalRetiro, '')).replace(/\D+/g, '');
    if (!numero || !window.HPCMS) return base;
    return Object.assign({}, base, {
        whatsappUrl: 'https://api.whatsapp.com/send/?phone=' + numero,
        telefono: window.HPCMS.formatearTel(numero)
    });
}

// Guarda la elección del cliente y la persiste junto al carrito
function setTipoEntrega(valor, sucursal) {
    tipoEntrega = valor;
    sucursalRetiro = normalizarSucursalRetiro(sucursal);

    if (modoEdicion) {
        return;
    }

    try {
        localStorage.setItem(TIPO_ENTREGA_STORAGE_KEY, valor);
        localStorage.setItem(SUCURSAL_RETIRO_STORAGE_KEY, sucursalRetiro);
    } catch (e) {
        console.error('Error al guardar el tipo de entrega en localStorage:', e);
    }
}

// Olvida la elección: se vuelve a preguntar al agregar el próximo "primer artículo"
function limpiarTipoEntrega() {
    tipoEntrega = '';
    sucursalRetiro = 'munro';

    try {
        localStorage.removeItem(TIPO_ENTREGA_STORAGE_KEY);
        localStorage.removeItem(SUCURSAL_RETIRO_STORAGE_KEY);
    } catch (e) {
        console.error('Error al limpiar el tipo de entrega de localStorage:', e);
    }
}

// El descuento del 10% solo corre para envíos. En modo edición el pedido original siempre
// es de envío (los de retiro no se registran en Firebase), así que lo mantiene.
function entregaConDescuento() {
    return modoEdicion || tipoEntrega === 'envio';
}

// Función para guardar el carrito en localStorage
function guardarCarritoLocal() {
    // No guardar en localStorage si estamos en modo edición
    if (modoEdicion) {
        return;
    }
    
    try {
        localStorage.setItem('carritoMayorista', JSON.stringify(carrito));
    } catch (e) {
        console.error('Error al guardar carrito en localStorage:', e);
    }
}

// Función para guardar el carrito en el pedido de Firebase (modo edición)
let _guardarPedidoTimer = null;
function guardarCarritoEnPedido() {
    if (!modoEdicion || !pedidoEditId) return;

    // Debounce de 1.5 segundos para agrupar cambios rápidos
    if (_guardarPedidoTimer) clearTimeout(_guardarPedidoTimer);
    _guardarPedidoTimer = setTimeout(() => {
        // Usar el snapshot original (itemsOriginalesPedido) para fusionar
        const nombresEnCarrito = new Set(carrito.map(c => c.nombre));

        // Items originales que no fueron tocados desde el catálogo
        const itemsFinales = itemsOriginalesPedido
            .filter(it => !nombresEnCarrito.has(it.nombre))
            .map(it => ({ ...it }));

        // Agregar items del carrito, sumando cantidad si ya existían en el pedido original
        carrito.forEach(sel => {
            const existeOriginal = itemsOriginalesPedido.find(it => it.nombre === sel.nombre);
            const item = {
                nombre: sel.nombre,
                cantidad: existeOriginal
                    ? existeOriginal.cantidad + sel.cantidad
                    : sel.cantidad,
                valorUSD: sel.precio,
                codigo: sel.codigo || '',
                categoria: sel.categoria || ''
            };
            // Solo incluir valorU y valorC si tienen un valor definido (Firebase rechaza undefined)
            if (existeOriginal?.valorU != null) item.valorU = existeOriginal.valorU;
            if (existeOriginal?.valorC != null) item.valorC = existeOriginal.valorC;
            itemsFinales.push(item);
        });

        db.ref('pedidos/' + pedidoEditId).update({
            items: itemsFinales,
            lastUpdated: Date.now()
        }).then(() => {
            console.log('Pedido actualizado automáticamente en Firebase');
        }).catch(err => {
            console.error('Error al guardar automáticamente en Firebase:', err);
        });
    }, 1500);
}

// Función para cargar el carrito desde localStorage
function cargarCarritoLocal() {
    // No cargar desde localStorage si estamos en modo edición
    if (modoEdicion) {
        return;
    }
    
    try {
        const carritoGuardado = localStorage.getItem('carritoMayorista');
        if (carritoGuardado) {
            carrito = JSON.parse(carritoGuardado);
        }

        // La entrega elegida solo tiene sentido mientras el carrito siga cargado
        const entregaGuardada = localStorage.getItem(TIPO_ENTREGA_STORAGE_KEY);
        if (carrito.length > 0 && (entregaGuardada === 'envio' || entregaGuardada === 'retiro')) {
            tipoEntrega = entregaGuardada;
        } else {
            limpiarTipoEntrega();
        }
        sucursalRetiro = normalizarSucursalRetiro(localStorage.getItem(SUCURSAL_RETIRO_STORAGE_KEY));

        if (carritoGuardado) {
            actualizarCarrito();
        }
    } catch (e) {
        console.error('Error al cargar carrito desde localStorage:', e);
        carrito = [];
        limpiarTipoEntrega();
    }
}

// === Último pedido del cliente (para el acceso rápido de la barra inferior) ===
// Solo se registran los pedidos de envío: son los únicos que llegan a Firebase y
// por lo tanto los únicos con un id que pueda abrir pedidos.html. Los de retiro
// se cierran por WhatsApp y no tienen id, así que no se guardan (el cliente
// siempre conserva la búsqueda por email del modal #ultimoPedidoModal).
const ULTIMO_PEDIDO_STORAGE_KEY = 'ultimoPedidoMayorista';

function guardarUltimoPedidoLocal({ id, email, unidades, total, timestamp }) {
    if (!id) return;

    try {
        localStorage.setItem(ULTIMO_PEDIDO_STORAGE_KEY, JSON.stringify({
            id: id,
            email: email || '',
            timestamp: timestamp || Date.now(),
            unidades: unidades || 0,
            total: total || 0
        }));
    } catch (e) {
        console.error('Error al guardar el último pedido en localStorage:', e);
    }
    // La barra inferior muestra un punto en "Pedidos" cuando hay algo guardado
    if (typeof window.refrescarPuntoPedido === 'function') window.refrescarPuntoPedido();
}

// Devuelve el registro guardado o null. Tolera JSON corrupto y registros viejos
// sin id: en ambos casos el llamador cae en la búsqueda por email.
function leerUltimoPedidoLocal() {
    try {
        const crudo = localStorage.getItem(ULTIMO_PEDIDO_STORAGE_KEY);
        if (!crudo) return null;

        const pedido = JSON.parse(crudo);
        if (!pedido || typeof pedido !== 'object' || !pedido.id) return null;

        return pedido;
    } catch (e) {
        console.error('Error al leer el último pedido desde localStorage:', e);
        return null;
    }
}

// === soporte para editar un pedido existente ===
const urlParams    = new URLSearchParams(window.location.search);
const pedidoEditId = urlParams.get('pedido');   // si viene de pedidos.html
const modoEdicion  = !!pedidoEditId;

if (modoEdicion) {
    // Limpiar el carrito guardado en localStorage al entrar en modo edición
    localStorage.removeItem('carritoMayorista');
    localStorage.removeItem(TIPO_ENTREGA_STORAGE_KEY);
    
    const aviso = document.createElement('div');
    aviso.id = 'aviso-edicion-pedido';
    aviso.innerHTML = `
        <span class="aviso-edicion-texto">
            <i class="fas fa-pen-to-square" aria-hidden="true"></i>
            <span>Estás editando un pedido: los artículos que agregues se sumarán al pedido original.</span>
        </span>
        <button type="button" class="aviso-edicion-btn" id="avisoEdicionEnviarBtn">
            <i class="fas fa-check-circle" aria-hidden="true"></i>
            <span>Guardar cambios</span>
        </button>
    `;
    document.body.appendChild(aviso);

    // Mismo camino que el botón "Enviar Pedido" del carrito: enviarPedido()
    // detecta modoEdicion y va directo a enviarPedidoFinal().
    document.getElementById('avisoEdicionEnviarBtn').addEventListener('click', enviarPedido);

    // El alto real del aviso mueve tanto el margen superior del body como el
    // punto donde se detiene el header sticky en escritorio (--aviso-edicion-alto,
    // sección 4.1 del CSS). Se mide en vez de fijarlo a mano porque el botón
    // puede pasar a una segunda línea en pantallas angostas.
    function ajustarAltoAvisoEdicion() {
        const alto = aviso.offsetHeight;
        document.documentElement.style.setProperty('--aviso-edicion-alto', alto + 'px');
        document.body.style.marginTop = alto + 'px';
    }
    ajustarAltoAvisoEdicion();
    window.addEventListener('resize', ajustarAltoAvisoEdicion);

    // Cargar los datos del pedido existente
    db.ref('pedidos/' + pedidoEditId).once('value')
        .then(snapshot => {
            if (snapshot.exists()) {
                const pedidoExistente = snapshot.val();
                // Guardar los datos del cliente del pedido existente
                datosExtraCliente = pedidoExistente.cliente || {};
                // Guardar snapshot de los items originales para el auto-guardado
                itemsOriginalesPedido = JSON.parse(JSON.stringify(pedidoExistente.items || []));
                console.log('Datos del pedido existente cargados:', pedidoExistente);

                // Quien llega desde el link del email también deja registrado el pedido
                // en este navegador, así "Pedidos" de la barra inferior le sirve después.
                // Se usan los datos reales del pedido, no los del carrito (que en modo
                // edición solo contiene los artículos que se están agregando ahora).
                const itemsPedido = pedidoExistente.items || [];
                guardarUltimoPedidoLocal({
                    id: pedidoEditId,
                    email: (pedidoExistente.cliente || {}).email || '',
                    timestamp: pedidoExistente.timestamp,
                    unidades: itemsPedido.reduce((sum, it) => sum + (Number(it.cantidad) || 0), 0),
                    total: itemsPedido.reduce((sum, it) => {
                        const precio = parseFloat(String(it.valorUSD).replace(/[^0-9.-]+/g, '')) || 0;
                        return sum + precio * (Number(it.cantidad) || 0);
                    }, 0)
                });
            }
        })
        .catch(error => {
            console.error('Error al cargar pedido existente:', error);
        });
}

const loadingOverlay = document.getElementById('loadingOverlay');

// Fetch data from Google Sheets
// El pedido lo dispara catalogo.html en un inline del <head> (window.__productosPromise)
// para que salga en paralelo con la descarga de Firebase/Font Awesome y no
// espere a que este archivo termine de bajar y ejecutar. Si ese inline falta o no
// pudo correr, se hace el fetch acá igual: el resto de la cadena es idéntico.
const _URL_PRODUCTOS = `https://sheets.googleapis.com/v4/spreadsheets/${GOOGLE_SHEETS_CONFIG.SPREADSHEET_ID}/values/${GOOGLE_SHEETS_CONFIG.RANGO}?key=${GOOGLE_SHEETS_CONFIG.API_KEY}`;
const _productosPromise = (window.__productosPromise && typeof window.__productosPromise.then === 'function')
    ? window.__productosPromise
    : fetch(_URL_PRODUCTOS);

_productosPromise
    .then(response => {
        if (!response.ok) throw new Error(`Error al acceder a la API: ${response.statusText}`);
        return response.json();
    })
    .then(data => {
        if (loadingOverlay) loadingOverlay.style.display = 'none'; // Ocultar el overlay de carga
        const items = data.values;
        if (!items || items.length === 0) throw new Error("No se encontraron datos en la hoja.");
        
        // y ordenar descendente por la fecha (índice 12 - columna M)
            productosHoja = items
                .filter(item => (item[3] || '').toString().trim() !== '') // Excluir filas con columna D vacía
            .sort((a, b) => {
                // Función para convertir fecha DD/MM/YYYY a objeto Date
                function parsearFecha(fechaStr) {
                    if (!fechaStr || fechaStr === '' || fechaStr === null || fechaStr === undefined) {
                        return new Date(1900, 0, 1); // Fecha muy antigua
                    }
                    
                    // Si está en formato DD/MM/YYYY
                    if (fechaStr.includes('/')) {
                        const partes = fechaStr.split('/');
                        if (partes.length === 3) {
                            const dia = parseInt(partes[0]);
                            const mes = parseInt(partes[1]) - 1; // Los meses en JS van de 0-11
                            const año = parseInt(partes[2]);
                            return new Date(año, mes, dia);
                        }
                    }
                    
                    // Si no puede parsearse, devolver fecha antigua
                    return new Date(1900, 0, 1);
                }
                
                // Obtener las fechas de la columna M (índice 12)
                const dateA = parsearFecha(a[12]);
                const dateB = parsearFecha(b[12]);
                
                // Ordenar por fecha descendente (más recientes primero)
                return dateB - dateA;
            });

        // Reglas del panel: fuera los artículos ocultos en este catálogo
        productos = productosHoja.filter(item => !articuloOculto(item));
        
        // Inicializar datosFiltrados con todos los productos
        datosFiltrados = productos;
        
        // Asegurar que el scroll esté en la parte superior al cargar
        window.scrollTo(0, 0);
        
        mostrarPagina(1);

        // Reglas de artículos del panel (ocultar / sin stock) en vivo
        aplicarFiltrosGlobal = aplicarFiltros;
        escucharReglasArticulos();

        // Vitrina de ofertas (solo catalogo.html); antes del refresco de stock de abajo,
        // que también recorre sus tarjetas
        pintarVitrinaOfertas();
        // El panel puede pausar las ofertas o cambiar sus textos con la página abierta
        aplicarFiltrosOfertas = aplicarFiltros;
        escucharPanelOfertas();

        // Primero refrescar la información de stock, luego aplicar filtros
        // Esto previene la condición de carrera en navegadores móviles
        setTimeout(() => {
            refreshStockInfo();
            // Reconciliar el carrito guardado (localStorage) contra el stock recién cargado:
            // evita que ítems viejos sin stock queden invisibles en el carrito y se envíen.
            reconciliarCarritoConStock();
            // Aplicar filtros después de actualizar el stock
            if (document.getElementById('filtroDisponibles').checked) {
                aplicarFiltros();
            }
            // Después de completar la carga inicial, permitir scroll hacia categorías
            setTimeout(() => {
                primeraCarga = false;
            }, 100);
        }, 100);

        // Usar la lista filtrada para obtener categorías
        const categoriasSet = new Set(productos.map(item => item[0]));
        const selectCategorias = document.getElementById('categorias');
        
        // Convertir a array, filtrar categorías vacías y ordenar alfabéticamente
        const categoriasOrdenadas = Array.from(categoriasSet)
            .filter(categoria => categoria && categoria.trim() !== '') // Filtrar categorías vacías
            .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })); // Ordenar alfabéticamente
        
        categoriasOrdenadas.forEach(categoria => {
            const option = document.createElement('option');
            option.value = categoria;
            option.textContent = categoria;
            selectCategorias.appendChild(option);
        });

        selectCategorias.addEventListener('change', () => {
            aplicarFiltros();
        });

        // Debounce: aplicarFiltros() normaliza texto, corre Levenshtein contra
        // todos los productos y redibuja la grilla. Hacerlo en cada tecla es
        // trabajo tirado; se espera a que el usuario haga una pausa corta.
        let _buscarTimer = null;
        document.getElementById('buscar').addEventListener('input', () => {
            clearTimeout(_buscarTimer);
            _buscarTimer = setTimeout(aplicarFiltros, 200);
        });

        document.getElementById('filtroDisponibles').addEventListener('change', () => {
            aplicarFiltros();
        });

        // Filtro "Ofertas": el chip de la barra y el botón de la vitrina
        const chipOfertas = document.getElementById('filtroOfertas');
        if (chipOfertas) {
            chipOfertas.addEventListener('click', () => {
                setSoloOfertas(!soloOfertas);
                aplicarFiltros();
            });
        }
        const btnVerOfertas = document.getElementById('verTodasOfertas');
        if (btnVerOfertas) {
            btnVerOfertas.addEventListener('click', () => {
                clearTimeout(_buscarTimer);
                // "Todas": sin categoría ni búsqueda que dejen ofertas afuera
                document.getElementById('categorias').value = 'todos';
                document.getElementById('buscar').value = '';
                setSoloOfertas(true);
                aplicarFiltros(); // mostrarPagina() lleva el scroll hasta los filtros
            });
        }

        document.getElementById('todos').addEventListener('click', () => {
            clearTimeout(_buscarTimer); // una búsqueda pendiente no debe pisar el reset
            // Resetear todos los filtros
            document.getElementById('categorias').value = 'todos';
            document.getElementById('buscar').value = '';
            document.getElementById('filtroDisponibles').checked = false;
            setSoloOfertas(false);
            // Resetear los datos filtrados para mostrar todos los productos
            datosFiltrados = productos;
            // Mostrar todos los productos
            mostrarPagina(1);
        });

        // Función auxiliar para normalizar texto (eliminar acentos y caracteres especiales)
        function normalizarTexto(texto) {
            if (!texto) return '';
            return texto
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "") // Elimina acentos
                .replace(/[^\w\s]/g, " ") // Reemplaza caracteres especiales por espacios
                .replace(/\s+/g, " ") // Normaliza espacios múltiples
                .trim();
        }
        
        // Algoritmo de Distancia de Levenshtein para búsqueda difusa
        function distanciaLevenshtein(a, b) {
            if (a.length === 0) return b.length;
            if (b.length === 0) return a.length;
            
            const matriz = [];
            
            // Inicializar la primera columna
            for (let i = 0; i <= b.length; i++) {
                matriz[i] = [i];
            }
            
            // Inicializar la primera fila
            for (let j = 0; j <= a.length; j++) {
                matriz[0][j] = j;
            }
            
            // Calcular distancias
            for (let i = 1; i <= b.length; i++) {
                for (let j = 1; j <= a.length; j++) {
                    if (b.charAt(i - 1) === a.charAt(j - 1)) {
                        matriz[i][j] = matriz[i - 1][j - 1];
                    } else {
                        matriz[i][j] = Math.min(
                            matriz[i - 1][j - 1] + 1, // Sustitución
                            matriz[i][j - 1] + 1,     // Inserción
                            matriz[i - 1][j] + 1      // Eliminación
                        );
                    }
                }
            }
            
            return matriz[b.length][a.length];
        }
        
        // Función para calcular tolerancia de errores según longitud de palabra
        function calcularTolerancia(longitudPalabra) {
            if (longitudPalabra <= 3) return 0;  // Palabras cortas: sin tolerancia
            if (longitudPalabra <= 5) return 1;  // Palabras medias: 1 error
            if (longitudPalabra <= 8) return 2;  // Palabras largas: 2 errores
            return 3;                             // Palabras muy largas: 3 errores
        }
        
        // Función para verificar coincidencia difusa entre dos palabras
        function coincidenciaDifusa(palabra1, palabra2) {
            const tolerancia = calcularTolerancia(palabra1.length);
            const distancia = distanciaLevenshtein(palabra1, palabra2);
            return distancia <= tolerancia;
        }
        
        // Función para verificar si todas las palabras del query están en el texto (con búsqueda difusa)
        function coincideBusquedaInteligente(texto, palabrasQuery) {
            const textoNormalizado = normalizarTexto(texto);
            const palabrasTexto = textoNormalizado.split(' ').filter(p => p.length > 0);
            
            // Cada palabra del query debe tener al menos una coincidencia (exacta o difusa) en el texto
            return palabrasQuery.every(palabraQuery => {
                // Primero intentar coincidencia exacta (más rápida)
                if (textoNormalizado.includes(palabraQuery)) {
                    return true;
                }
                
                // Si no hay coincidencia exacta, intentar búsqueda difusa
                return palabrasTexto.some(palabraTexto => 
                    coincidenciaDifusa(palabraQuery, palabraTexto)
                );
            });
        }

        // Función para aplicar todos los filtros combinados
        function aplicarFiltros() {
            const categoria = document.getElementById('categorias').value;
            const query = document.getElementById('buscar').value;
            const soloDisponibles = document.getElementById('filtroDisponibles').checked;
            let filtrados = productos;
            
            // Filtrar por categoría
            if (categoria !== "todos") {
                filtrados = filtrados.filter(item => item[0] === categoria);
            }

            // Solo artículos en oferta (columna J)
            if (soloOfertas) {
                filtrados = filtrados.filter(item => getOferta(item));
            }
            
            // Filtrar por búsqueda (búsqueda inteligente mejorada)
            if (query.trim() !== '') {
                const queryNormalizado = normalizarTexto(query);
                const palabrasQuery = queryNormalizado.split(' ').filter(p => p.length > 0);
                
                filtrados = filtrados.filter(item => {
                    const nombre = item[3] || '';
                    const codigoNormalizado = normalizarTexto(item[2] || '');

                    const coincidePorNombre = coincideBusquedaInteligente(nombre, palabrasQuery);
                    const coincidePorCodigo = palabrasQuery.every(p => codigoNormalizado.includes(p));

                    return coincidePorNombre || coincidePorCodigo;
                });
            }
            
            // Filtrar por disponibilidad (solo disponibles y pocas unidades)
            if (soloDisponibles) {
                filtrados = filtrados.filter(item => {
                    // Mostrar solo si tiene stock válido (mayor a 1)
                    return getStockDe(item) > 1;
                });
            }
            
            // Guardar los datos filtrados en la variable global
            datosFiltrados = filtrados;
            mostrarPagina(1, filtrados);
        }
    })
    .catch(error => {
        if (loadingOverlay) loadingOverlay.style.display = 'none'; // Ocultar el overlay de carga en caso de error
        console.error('Error al cargar los datos:', error);
        document.querySelector('#error').textContent = error.message;
    });

// === Vitrina y filtro de ofertas ===
let soloOfertas = false;

// Estado del filtro "Ofertas": chip de la barra + aviso de condiciones sobre la grilla
function setSoloOfertas(valor) {
    soloOfertas = !!valor;
    const chip = document.getElementById('filtroOfertas');
    if (chip) chip.setAttribute('aria-pressed', soloOfertas ? 'true' : 'false');
    const aviso = document.getElementById('ofertasAvisoFiltro');
    if (aviso) aviso.hidden = !soloOfertas;
}

// Dibuja la vitrina con todos los artículos que tienen valor en la columna J.
// Sin ofertas, la sección y el chip quedan ocultos.
function pintarVitrinaOfertas() {
    const seccion = document.getElementById('ofertas');
    const carril = document.getElementById('ofertasCarril');
    const chip = document.getElementById('filtroOfertas');
    if (!OFERTAS_HABILITADAS || !seccion || !carril) return;

    const enOferta = productos.filter(item => getOferta(item));
    // Primero lo que se puede comprar; los agotados van al final
    const lista = enOferta.filter(item => getStockDe(item) > 0)
        .concat(enOferta.filter(item => getStockDe(item) <= 0));

    // Sin ofertas en la hoja, o pausadas desde el panel
    if (lista.length === 0) {
        seccion.hidden = true;
        carril.innerHTML = '';
        if (chip) chip.hidden = true;
        return;
    }

    carril.innerHTML = '';
    lista.forEach((item, i) => {
        const card = crearCard(item);
        card.style.animationDelay = `${Math.min(i, 8) * 70}ms`; // entrada escalonada
        carril.appendChild(card);
    });
    sincronizarCardsConCarrito();

    const n = lista.length;
    const cuenta = document.getElementById('ofertasCuenta');
    const titulo = document.getElementById('ofertasTitulo');
    const chipN = document.getElementById('filtroOfertasN');
    if (cuenta) cuenta.textContent = String(n).padStart(2, '0');
    if (titulo) titulo.textContent = n === 1
        ? textoOferta('ofertasTituloUno', 'artículo a precio de oferta')
        : textoOferta('ofertasTituloVarios', 'artículos a precio de oferta');
    if (chipN) chipN.textContent = n;

    seccion.hidden = false;
    if (chip) chip.hidden = false;

    // Flechas y barra de progreso del carril (se enganchan una sola vez)
    if (!carril.dataset.listo) {
        carril.dataset.listo = '1';
        const barra = document.getElementById('ofertasProgreso');
        const paso = () => {
            const card = carril.querySelector('.card');
            return card ? card.getBoundingClientRect().width + 18 : 250;
        };
        const actualizar = () => {
            const max = carril.scrollWidth - carril.clientWidth;
            seccion.classList.toggle('sin-desborde', max <= 2);
            if (!barra) return;
            const visible = carril.clientWidth / carril.scrollWidth;
            barra.style.width = (visible * 100) + '%';
            barra.style.transform = `translateX(${max > 0 ? (carril.scrollLeft / max) * ((1 / visible) - 1) * 100 : 0}%)`;
        };
        carril.addEventListener('scroll', actualizar, { passive: true });
        window.addEventListener('resize', actualizar);
        const prev = document.getElementById('ofertasPrev');
        const next = document.getElementById('ofertasNext');
        if (prev) prev.addEventListener('click', () => carril.scrollBy({ left: -paso(), behavior: 'smooth' }));
        if (next) next.addEventListener('click', () => carril.scrollBy({ left: paso(), behavior: 'smooth' }));
        carril._actualizarProgreso = actualizar;
    }
    requestAnimationFrame(carril._actualizarProgreso);
}

// --- Cambios desde el Panel Catálogos HomePoint (pausa de ofertas y textos de tarjeta) ---
let aplicarFiltrosOfertas = null; // aplicarFiltros() vive dentro de la carga de productos
let _firmaPanelOfertas = null;

function firmaPanelOfertas() {
    return JSON.stringify([ofertasActivas(),
        ['ofertaEtiqueta', 'ofertaSello', 'ofertaCondicion', 'ofertaNotaCarrito', 'ofertasTituloUno', 'ofertasTituloVarios']
            .map(k => cmsValor('textos.' + k, ''))]);
}

function escucharPanelOfertas() {
    if (!OFERTAS_HABILITADAS) return;
    _firmaPanelOfertas = firmaPanelOfertas();
    if (!window.HPCMS || typeof window.HPCMS.alCambiar !== 'function') return;
    // alCambiar corre en cada aplicación del panel (y una vez por minuto, para las
    // vigencias): solo se redibuja si cambió algo que afecte a las ofertas.
    window.HPCMS.alCambiar(() => {
        const firma = firmaPanelOfertas();
        if (firma === _firmaPanelOfertas) return;
        _firmaPanelOfertas = firma;
        redibujarOfertas();
    });
}

function redibujarOfertas() {
    if (!productos.length) return;
    pintarVitrinaOfertas();

    // Pausadas con el filtro "Ofertas" puesto: se quita y se vuelve a filtrar
    if (soloOfertas && !ofertasActivas()) {
        setSoloOfertas(false);
        if (aplicarFiltrosOfertas) { aplicarFiltrosOfertas(); refreshStockInfo(); }
    } else {
        // Misma página, sin mover el scroll (mostrarPagina() lo llevaría a los filtros)
        const datos = datosFiltrados && datosFiltrados.length ? datosFiltrados : productos;
        const inicio = (currentPage - 1) * ITEMS_PER_PAGE;
        cargarGrid(datos.slice(inicio, inicio + ITEMS_PER_PAGE));
        refreshStockInfo();
    }

    // Artículos que se sumaron al carrito con las ofertas pausadas: completar su precio
    let cambiado = false;
    carrito.forEach(cartItem => {
        if (cartItem.precioOferta) return;
        const producto = productos.find(p => String(p[2] || '').trim() === String(cartItem.codigo || '').trim());
        const precio = precioOfertaDe(producto);
        if (precio) { cartItem.precioOferta = precio; cambiado = true; }
    });
    actualizarCarrito();
    if (cambiado) guardarCarritoLocal();
}

let primeraCarga = true;
function mostrarPagina(pagina, datos = productos) {
    currentPage = pagina;
    const totalPaginas = Math.ceil(datos.length / ITEMS_PER_PAGE);
    const inicio = (pagina - 1) * ITEMS_PER_PAGE;
    const fin = inicio + ITEMS_PER_PAGE;
    const datosPagina = datos.slice(inicio, fin);

    cargarGrid(datosPagina);
    actualizarPaginacion(pagina, datos);

    // Solo hacer scroll si no se está escribiendo en el campo de búsqueda
    if (!_redibujoSilencioso && document.activeElement !== document.getElementById('buscar')) {
        // Usar setTimeout para asegurar que el DOM se haya actualizado
        setTimeout(() => {
            if (primeraCarga) {
                // En la primera carga, mantener scroll arriba
                window.scrollTo({ top: 0, behavior: 'auto' });
            } else {
                // En interacciones posteriores, scroll hacia categorías
                const selectCategorias = document.getElementById('categorias');
                if (selectCategorias) {
                    const rect = selectCategorias.getBoundingClientRect();
                    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
                    // En escritorio el header queda fijo arriba: hay que descontar
                    // su alto o el filtro aterriza escondido detrás. En móvil el
                    // header no es fijo y offsetHeaderFijo() devuelve 0.
                    const offsetHeader = typeof window.offsetHeaderFijo === 'function'
                        ? window.offsetHeaderFijo()
                        : 0;
                    window.scrollTo({
                        top: rect.top + scrollTop - offsetHeader - 20, // 20px de margen superior
                        behavior: 'smooth'
                    });
                }
            }
        }, 0);
    }
}

function cargarGrid(data) {
    const grid = document.getElementById('catalogo');
    grid.innerHTML = '';

    data.forEach(item => grid.appendChild(crearCard(item)));

    // Las tarjetas se dibujan siempre con el botón de agregar: reflejar lo que ya está en el carrito
    sincronizarCardsConCarrito();
}

// Arma la tarjeta completa de un artículo (con sus controles de carrito).
// La usan la grilla y la vitrina de ofertas: un mismo artículo puede estar en las
// dos a la vez, por eso los cambios de cantidad se replican en la otra tarjeta.
function crearCard(item) {
        const card = document.createElement('div');
        card.classList.add('card');
        const oferta = getOferta(item);

        // Agregar input hidden con el código del artículo para referencias posteriores
        const hiddenCode = document.createElement('input');
        hiddenCode.type = 'hidden';
        hiddenCode.value = item[2]; // Código del artículo
        card.appendChild(hiddenCode);

        // Agregar ícono de información si hay descripción o tamaño
        const descripcion = item[14] || ''; // Columna O
        const tamano = item[15] || ''; // Columna P
        
        if (descripcion || tamano) {
            const infoIcon = document.createElement('div');
            infoIcon.classList.add('info-icon');
            infoIcon.innerHTML = '<i class="fas fa-info"></i>';
            infoIcon.title = 'Ver información adicional';
            infoIcon.addEventListener('click', () => {
                mostrarInfoModal(item[3], descripcion, tamano);
            });
            card.appendChild(infoIcon);
        }

        // 1. Imagen
        if (isValidImageUrl(item[1])) {
            let imageUrls = [];
            if (item[1].indexOf(',') !== -1) {
                imageUrls = item[1].split(',').map(url => getCacheBustedURL(url.trim()));
            } else {
                imageUrls.push(getCacheBustedURL(item[1]));
            }
            const img = document.createElement('img');
            img.src = imageUrls[0];
            img.referrerPolicy = 'no-referrer';
            img.loading = 'lazy';
            let fallbackStep = 0; // 0 = primer link, 1 = cuarto link, 2 = no-disponible
            img.onerror = function() {
                if (fallbackStep === 0 && imageUrls[3]) {
                    fallbackStep = 1;
                    this.src = imageUrls[3]; // Si falla la primera, probar la cuarta
                } else {
                    fallbackStep = 2;
                    this.src = getCacheBustedURL('no-disponible.png'); // Imagen de respaldo
                }
            };
            img.addEventListener('click', () => {
                abrirLightbox(imageUrls);
            });
            card.appendChild(img);
        }

        // 2. Nombre del Artículo
        const articulo = document.createElement('h3');
        articulo.textContent = item[3];
        card.appendChild(articulo);

        // 3. Código
        const info = document.createElement('div');
        info.classList.add('info');
        info.textContent = `Código: ${item[2]}`;
        card.appendChild(info);

        // 4. Disponibilidad de stock (ahora desde columna K, item[10])
        const stockInfo = document.createElement('div');
        stockInfo.classList.add('stock-info');
        stockInfo.style.margin = '5px 0';
        stockInfo.style.fontWeight = 'bold';

        let stock = getStockDe(item);
        const { label: stockLabel, color: stockColor } = getStockLabel(stock, item[6]);
        stockInfo.innerHTML = `<span style="color: ${stockColor};">${stockLabel}</span>`;
        card.appendChild(stockInfo);

        if (oferta) {
            // 5-6. En oferta: etiqueta colgante, sello de ahorro y bloque de precio
            // (oferta en grande, lista tachada). El valor mayorista no se muestra.
            card.classList.add('card--oferta');

            const tag = document.createElement('span');
            tag.className = 'oferta-tag';
            tag.textContent = textoOferta('ofertaEtiqueta', 'Oferta');
            card.appendChild(tag);

            if (oferta.ahorroPct > 0 && card.querySelector('img')) {
                const sello = document.createElement('span');
                sello.className = 'oferta-sello';
                sello.setAttribute('aria-label', `${oferta.ahorroPct}% de ahorro`);
                sello.innerHTML = `−${oferta.ahorroPct}%<small>${escaparHTML(textoOferta('ofertaSello', 'Ahorro'))}</small>`;
                card.appendChild(sello);
            }

            const bloque = document.createElement('div');
            bloque.className = 'oferta-precio';
            bloque.innerHTML = `
                ${oferta.ahorroPct > 0 ? `<span class="oferta-antes">Lista <s>$${formatearMiles(oferta.lista)}</s></span>` : ''}
                <span class="oferta-ahora"><small>$</small>${formatearMiles(oferta.oferta)}</span>
                <span class="oferta-condicion">${escaparHTML(textoOferta('ofertaCondicion', 'Efectivo · retiro en local'))}</span>
            `;
            card.appendChild(bloque);
        } else {
            // 5. Valor $
            const valorPesos = document.createElement('p');
            valorPesos.innerHTML = `<strong>Valor $</strong> ${item[VALOR_CONSUMIDOR]}`;
            valorPesos.style.margin = '10px 0 5px 0';
            card.appendChild(valorPesos);

            // 6. Valor Mayorista
            const valorUSD = document.createElement('p');
            valorUSD.innerHTML = `<strong>Mayorista $</strong> ${item[VALOR_MAYORISTA]}`;
            valorUSD.style.margin = '0 0 15px 0';
            valorUSD.style.fontSize = '15px';
            valorUSD.style.color = '#F57C00';
            card.appendChild(valorUSD);
        }

        // 7. Cantidad + Botón carrito
        const actionContainer = document.createElement('div');
        actionContainer.style.display = 'flex';
        actionContainer.style.alignItems = 'center';
        actionContainer.style.justifyContent = 'center';
        actionContainer.style.gap = '5px';
        actionContainer.style.minHeight = '50px';

        // Contenedor para el control de cantidad (inicialmente oculto)
        const quantityContainer = document.createElement('div');
        quantityContainer.style.display = 'none';
        quantityContainer.style.alignItems = 'center';
        quantityContainer.style.gap = '5px';
        quantityContainer.style.transition = 'all 0.3s ease';
        quantityContainer.style.opacity = '0';

        // Botón decrementar
        const btnDecrementar = document.createElement('button');
        btnDecrementar.innerHTML = '-';
        btnDecrementar.style.padding = '5px 10px';
        btnDecrementar.style.fontSize = '16px';
        btnDecrementar.style.height = '35px';
        btnDecrementar.style.width = '35px';
        btnDecrementar.style.backgroundColor = '#ff9800';
        btnDecrementar.style.color = '#fff';
        btnDecrementar.style.border = '1px solid #ff9800';
        btnDecrementar.style.borderRadius = '4px';
        btnDecrementar.style.cursor = 'pointer';

        // Campo de cantidad
        const cantidadSelector = document.createElement('input');
        cantidadSelector.type = 'number';
        cantidadSelector.min = '1';
        cantidadSelector.value = '1';
        cantidadSelector.style.width = '50px';
        cantidadSelector.style.height = '35px';
        cantidadSelector.style.padding = '5px';
        cantidadSelector.style.textAlign = 'center';
        cantidadSelector.style.border = '1px solid #ddd';
        cantidadSelector.style.borderRadius = '4px';

        // Botón incrementar
        const btnIncrementar = document.createElement('button');
        btnIncrementar.innerHTML = '+';
        btnIncrementar.style.padding = '5px 10px';
        btnIncrementar.style.fontSize = '16px';
        btnIncrementar.style.height = '35px';
        btnIncrementar.style.width = '35px';
        btnIncrementar.style.backgroundColor = '#ff9800';
        btnIncrementar.style.color = '#fff';
        btnIncrementar.style.border = '1px solid #ff9800';
        btnIncrementar.style.borderRadius = '4px';
        btnIncrementar.style.cursor = 'pointer';

        // Agregar elementos al contenedor de cantidad
        quantityContainer.appendChild(btnDecrementar);
        quantityContainer.appendChild(cantidadSelector);
        quantityContainer.appendChild(btnIncrementar);

        // Botón inicial del carrito
        const btnCarrito = document.createElement('button');
        btnCarrito.innerHTML = '<i class="fas fa-cart-plus"></i>';
        btnCarrito.style.padding = '10px 10px';
        btnCarrito.style.fontSize = '16px';
        btnCarrito.style.height = '50px';
        btnCarrito.style.width = '50px';
        btnCarrito.style.backgroundColor = '#4CAF50';
        btnCarrito.style.color = '#fff';
        btnCarrito.style.border = '1px solid #4CAF50';
        btnCarrito.style.borderRadius = '4px';
        btnCarrito.style.cursor = 'pointer';
        btnCarrito.style.transition = 'all 0.3s ease';
        btnCarrito.classList.add('btn-agregar-carrito');

        // Establecer máximo basado en stock disponible (desde columna K)
        if (!isNaN(stock) && stock > 0) {
            cantidadSelector.max = stock;
            cantidadSelector.title = `Máximo ${stock} unidades disponibles`;
        } else {
            // Sin stock disponible o sin información de stock
            btnCarrito.disabled = true;
            btnCarrito.style.backgroundColor = '#cccccc';
            btnCarrito.style.borderColor = '#cccccc';
            btnCarrito.style.cursor = 'not-allowed';
            btnCarrito.title = 'Sin stock disponible';
        }

        // Función para actualizar carrito
        function actualizarArticuloEnCarrito() {
            const cantidad = parseInt(cantidadSelector.value);
            if (cantidad > 0) {
                const existe = carrito.find(cartItem => cartItem.nombre === articulo.textContent);
                if (existe) {
                    existe.cantidad = cantidad;
                } else {
                    agregarAlCarrito(articulo.textContent, item[6], cantidad, item[2], item[0],
                        precioOfertaDe(item));
                    sincronizarGemelas(card);
                    return; // agregarAlCarrito ya guarda en Firebase si es modo edición
                }
                sincronizarGemelas(card);
                actualizarCarrito();
                guardarCarritoLocal();

                // En modo edición, guardar automáticamente en Firebase
                if (modoEdicion && pedidoEditId) {
                    guardarCarritoEnPedido();
                }
            }
        }

        // Función para mostrar control de cantidad
        function mostrarControlCantidad() {
            btnCarrito.style.opacity = '0';
            btnCarrito.style.transform = 'scale(0.8)';
            
            setTimeout(() => {
                btnCarrito.style.display = 'none';
                quantityContainer.style.display = 'flex';
                
                setTimeout(() => {
                    quantityContainer.style.opacity = '1';
                    quantityContainer.style.transform = 'scale(1)';
                }, 50);
            }, 150);
        }

        // Evento click del botón carrito
        btnCarrito.addEventListener('click', () => {
            // Consultar stock desde columna K
            const stockDisponibleClick = getStockDe(item);
            if (isNaN(stockDisponibleClick) || stockDisponibleClick <= 0) {
                alert('Este producto no tiene stock disponible.');
                return;
            }
            // Con el primer artículo se elige antes el tipo de entrega:
            // si el cliente cierra el modal sin elegir, no se agrega nada.
            pedirTipoEntregaSiHaceFalta(() => {
                // Agregar al carrito y mostrar control
                cantidadSelector.value = '1';
                actualizarArticuloEnCarrito();
                mostrarControlCantidad();
            });
        });

        // Eventos de los botones de cantidad
        btnIncrementar.addEventListener('click', () => {
            // Consultar stock desde columna K
            const stockDisponibleClick = getStockDe(item);
            const cantidad = parseInt(cantidadSelector.value);
            if (!isNaN(stockDisponibleClick) && cantidad >= stockDisponibleClick) {
                alert(`Stock insuficiente. Solo hay ${stockDisponibleClick} unidades disponibles.`);
                return;
            }
            cantidadSelector.value = cantidad + 1;
            actualizarArticuloEnCarrito();
        });

        btnDecrementar.addEventListener('click', () => {
            const cantidad = parseInt(cantidadSelector.value);
            if (cantidad > 1) {
                cantidadSelector.value = cantidad - 1;
                actualizarArticuloEnCarrito();
            } else {
                // Remover del carrito y volver al botón inicial
                const existe = carrito.find(cartItem => cartItem.nombre === articulo.textContent);
                if (existe) {
                    const index = carrito.indexOf(existe);
                    carrito.splice(index, 1);
                    sincronizarGemelas(card);
                    actualizarCarrito();
                    guardarCarritoLocal();

                    // En modo edición, guardar automáticamente en Firebase
                    if (modoEdicion && pedidoEditId) {
                        guardarCarritoEnPedido();
                    }
                }

                // Animación de vuelta al botón carrito
                quantityContainer.style.opacity = '0';
                quantityContainer.style.transform = 'scale(0.8)';
                
                setTimeout(() => {
                    quantityContainer.style.display = 'none';
                    btnCarrito.style.display = 'block';
                    btnCarrito.style.opacity = '0';
                    btnCarrito.style.transform = 'scale(0.8)';
                    
                    setTimeout(() => {
                        btnCarrito.style.opacity = '1';
                        btnCarrito.style.transform = 'scale(1)';
                    }, 50);
                }, 150);
            }
        });

        // Evento change del input de cantidad
        cantidadSelector.addEventListener('change', () => {
            const cantidad = parseInt(cantidadSelector.value);
            const stockDisponibleClick = getStockDe(item);
            if (cantidad <= 0) {
                cantidadSelector.value = '1';
            } else if (!isNaN(stockDisponibleClick) && cantidad > stockDisponibleClick) {
                alert(`Stock insuficiente. Solo hay ${stockDisponibleClick} unidades disponibles.`);
                cantidadSelector.value = stockDisponibleClick;
            }
            actualizarArticuloEnCarrito();
        });

        // Agregar elementos al contenedor principal
        actionContainer.appendChild(btnCarrito);
        actionContainer.appendChild(quantityContainer);

        card.appendChild(actionContainer);
        return card;
}

// Deja los controles de cada tarjeta acordes al carrito: si el artículo ya está cargado
// muestra el selector con su cantidad; si no, el botón de agregar.
// Sin animación: se usa al (re)dibujar el catálogo o cuando el carrito cambia por fuera de la tarjeta.
function sincronizarCardsConCarrito(excluir) {
    document.querySelectorAll('.card').forEach(card => {
        if (card === excluir) return;
        const nombre = card.querySelector('h3')?.textContent;
        const btnCarrito = card.querySelector('.btn-agregar-carrito');
        const cantidadInput = card.querySelector('input[type="number"]');
        const quantityContainer = cantidadInput?.parentElement;
        if (!nombre || !btnCarrito || !cantidadInput || !quantityContainer) return;

        const enCarrito = carrito.find(item => item.nombre === nombre);

        if (enCarrito) {
            cantidadInput.value = enCarrito.cantidad;
            btnCarrito.style.display = 'none';
            quantityContainer.style.display = 'flex';
            quantityContainer.style.opacity = '1';
            quantityContainer.style.transform = 'scale(1)';
        } else {
            cantidadInput.value = '1';
            quantityContainer.style.display = 'none';
            quantityContainer.style.opacity = '0';
            quantityContainer.style.transform = 'scale(0.8)';
            btnCarrito.style.display = 'block';
            btnCarrito.style.opacity = '1';
            btnCarrito.style.transform = 'scale(1)';
        }
    });
}

// Un artículo en oferta puede estar a la vez en la vitrina y en la grilla: al tocar
// una tarjeta se acomodan las demás (la tocada sigue con su propia animación).
function sincronizarGemelas(card) {
    if (OFERTAS_HABILITADAS) sincronizarCardsConCarrito(card);
}

// Función para refrescar la información de stock en todas las tarjetas visibles
function refreshStockInfo() {
    const cards = document.querySelectorAll('.card');
    cards.forEach(card => {
        const stockInfo = card.querySelector('.stock-info');
        if (stockInfo) {
            // Obtener el código del artículo desde el input hidden
            const hiddenInput = card.querySelector('input[type="hidden"]');
            if (hiddenInput) {
                // Buscar el producto en la lista global productos
                const codigo = hiddenInput.value;
                const producto = productos.find(item => item[2] === codigo);
                let stock = getStockDe(producto);
                const { label: stockLabel, color: stockColor } = getStockLabel(stock, producto ? producto[6] : 0);
                stockInfo.innerHTML = `<span style="color: ${stockColor};">${stockLabel}</span>`;

                // También actualizar los controles de cantidad si existen
                const cantidadSelector = card.querySelector('input[type="number"]');
                const btnCarrito = card.querySelector('.btn-agregar-carrito');

                if (cantidadSelector) {
                    if (!isNaN(stock) && stock > 0) {
                        cantidadSelector.max = stock;
                        cantidadSelector.disabled = false;
                        cantidadSelector.title = `Máximo ${stock} unidades disponibles`;

                        // Rehabilitar botón carrito si existe y está deshabilitado
                        if (btnCarrito && btnCarrito.disabled) {
                            btnCarrito.disabled = false;
                            btnCarrito.style.backgroundColor = '#4CAF50';
                            btnCarrito.style.borderColor = '#4CAF50';
                            btnCarrito.style.cursor = 'pointer';
                            btnCarrito.title = '';
                        }
                    } else {
                        cantidadSelector.disabled = true;
                        cantidadSelector.title = 'Sin stock disponible';

                        // Deshabilitar botón carrito si existe
                        if (btnCarrito) {
                            btnCarrito.disabled = true;
                            btnCarrito.style.backgroundColor = '#cccccc';
                            btnCarrito.style.borderColor = '#cccccc';
                            btnCarrito.style.cursor = 'not-allowed';
                            btnCarrito.title = 'Sin stock disponible';
                        }
                    }
                }
            }
        }
    });
}

// Reconcilia el carrito (típicamente restaurado desde localStorage) contra el stock
// ya cargado en `productos`: quita ítems sin stock y clampa cantidades excedidas.
// Solo aplica en modo normal (el modo edición no usa localStorage).
function reconciliarCarritoConStock() {
    if (modoEdicion || carrito.length === 0 || productos.length === 0) return;

    let cambiado = false;
    for (let i = carrito.length - 1; i >= 0; i--) {
        const cartItem = carrito[i];
        const codigo = (cartItem.codigo || '').toString().trim();
        let producto = codigo ? productos.find(p => (p[2] || '').toString().trim() === codigo) : null;
        if (!producto) producto = productos.find(p => (p[3] || '').toString().trim() === cartItem.nombre);

        const stockDisponible = getStockDe(producto);
        if (stockDisponible <= 0) {
            carrito.splice(i, 1);
            cambiado = true;
            continue;
        } else if (cartItem.cantidad > stockDisponible) {
            cartItem.cantidad = stockDisponible;
            cambiado = true;
        }

        // La oferta puede haber cambiado o terminado desde que se armó el carrito:
        // se toma siempre la vigente en la hoja.
        // Se mira la hoja aunque estén pausadas: la pausa la resuelve ofertaAplicadaEnCarrito().
        if (OFERTAS_HABILITADAS) {
            const vigente = precioOfertaDe(producto);
            if ((cartItem.precioOferta || null) !== vigente) {
                if (vigente) cartItem.precioOferta = vigente;
                else delete cartItem.precioOferta;
                cambiado = true;
            }
        }
    }

    if (cambiado) {
        actualizarCarrito();
        guardarCarritoLocal();
        sincronizarCardsConCarrito();
    }
}

// Antes de sumar el primer artículo hay que saber cómo lo va a recibir el cliente.
// Si cierra el modal sin elegir, no se ejecuta el callback y no se agrega nada al carrito.
function pedirTipoEntregaSiHaceFalta(onElegido) {
    if (modoEdicion || tipoEntrega) {
        onElegido();
        return;
    }
    mostrarModalTipoEntrega(onElegido); // definida en catalogo.html
}

function agregarAlCarrito(nombre, precio, cantidad, codigo, categoria, precioOferta) {
    const existe = carrito.find(item => item.nombre === nombre);
    if (existe) {
        // Si el artículo ya existe, actualizamos la cantidad
        existe.cantidad += cantidad;
    } else {
        // Si no existe, lo agregamos al carrito. precio es siempre el de lista
        // (el que viaja a Firebase); precioOferta solo se cobra con retiro.
        const nuevo = { nombre, precio, cantidad, codigo, categoria };
        if (precioOferta) nuevo.precioOferta = precioOferta;
        carrito.push(nuevo);
    }
    actualizarCarrito();
    guardarCarritoLocal();

    // En modo edición, guardar automáticamente en Firebase
    if (modoEdicion && pedidoEditId) {
        guardarCarritoEnPedido();
    }
}

function getMaxVisiblePaginationButtons() {
    // Cada botón ocupa 48px (40px ancho + 8px margen), ajusta si tu CSS es diferente
    const minButtonWidth = 48;
    const container = document.getElementById('pagination');
    let availableWidth = window.innerWidth;
    if (container) {
        // Si la paginación está en un contenedor más pequeño, usa su ancho
        availableWidth = container.offsetWidth || availableWidth;
    }
    // Deja espacio para botones "Anterior" y "Siguiente" (2x100px)
    const reserved = 220;
    const maxButtons = Math.max(3, Math.floor((availableWidth - reserved) / minButtonWidth));
    return Math.min(maxButtons, 15); // Límite máximo de 15 botones
}

function actualizarPaginacion(paginaActual, datos) {
    const pagination = document.getElementById('pagination');
    pagination.innerHTML = '';

    const totalPaginas = Math.ceil(datos.length / ITEMS_PER_PAGE);

    // Botón "Anterior"
    if (paginaActual > 1) {
        const btnAnterior = document.createElement('button');
        btnAnterior.textContent = 'Anterior';
        btnAnterior.style.width = '100px';
        btnAnterior.addEventListener('click', () => mostrarPagina(paginaActual - 1, datos));
        pagination.appendChild(btnAnterior);
    }

    // Botones numerados
    const MAX_VISIBLE_BUTTONS = getMaxVisiblePaginationButtons();
    let startPage = Math.max(1, paginaActual - Math.floor(MAX_VISIBLE_BUTTONS / 2));
    let endPage = Math.min(totalPaginas, startPage + MAX_VISIBLE_BUTTONS - 1);

    if (endPage - startPage < MAX_VISIBLE_BUTTONS - 1) {
        startPage = Math.max(1, endPage - MAX_VISIBLE_BUTTONS + 1);
    }

    for (let i = startPage; i <= endPage; i++) {
        const btnPagina = document.createElement('button');
        btnPagina.textContent = i;
        btnPagina.classList.add('pagination-button');
        if (i === paginaActual) {
            btnPagina.classList.add('active'); // Clase para el botón activo
        }
        btnPagina.addEventListener('click', () => mostrarPagina(i, datos));
        pagination.appendChild(btnPagina);
    }

    // Botón "Siguiente"
    if (paginaActual < totalPaginas) {
        const btnSiguiente = document.createElement('button');
        btnSiguiente.textContent = 'Siguiente';
        btnSiguiente.style.width = '100px'; // Define el ancho del botón
        btnSiguiente.addEventListener('click', () => mostrarPagina(paginaActual + 1, datos));
        pagination.appendChild(btnSiguiente);
    }
}

// Recalcular paginación al redimensionar la ventana
window.addEventListener('resize', () => {
    // Usar datosFiltrados si existen filtros aplicados, sino productos
    if (typeof currentPage !== 'undefined') {
        const datosActuales = datosFiltrados.length > 0 ? datosFiltrados : productos;
        actualizarPaginacion(currentPage, datosActuales);
    }
});

function isValidImageUrl(url) {
    return url && url.match(/\.(jpeg|jpg|gif|png)$/i);
}

// Precarga una URL y resuelve true si la imagen responde, false si falla
function precargarImagen(url) {
    return new Promise((resolve) => {
        const test = new Image();
        test.referrerPolicy = 'no-referrer';
        test.onload = () => resolve(true);
        test.onerror = () => resolve(false);
        test.src = url;
    });
}

function abrirLightbox(images) {
    const lightbox = document.getElementById('lightbox');
    const lightboxImg = document.getElementById('lightbox-img');

    // Abrir el lightbox de inmediato mostrando la primera imagen candidata
    currentLightboxImages = images.slice();
    currentImageIndex = 0;
    lightboxImg.src = currentLightboxImages[currentImageIndex] || getCacheBustedURL('no-disponible.png');
    lightbox.style.display = 'flex';
    actualizarBotonesLightbox();

    // Filtrar en segundo plano: quedarnos solo con las imágenes que responden,
    // conservando el orden original
    Promise.all(images.map(precargarImagen)).then((resultados) => {
        // Si el lightbox se cerró mientras precargábamos, no hacemos nada
        if (lightbox.style.display === 'none') return;

        const validas = images.filter((_, i) => resultados[i]);
        currentLightboxImages = validas.length > 0
            ? validas
            : [getCacheBustedURL('no-disponible.png')];
        currentImageIndex = 0;
        lightboxImg.src = currentLightboxImages[currentImageIndex];
        actualizarBotonesLightbox();
    });
}

function actualizarBotonesLightbox() {
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    if (currentLightboxImages.length > 1) {
        prevBtn.style.display = 'block';
        nextBtn.style.display = 'block';
    } else {
        prevBtn.style.display = 'none';
        nextBtn.style.display = 'none';
    }
}

document.getElementById('next-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentLightboxImages.length > 0) {
        currentImageIndex = (currentImageIndex + 1) % currentLightboxImages.length;
        document.getElementById('lightbox-img').src = currentLightboxImages[currentImageIndex];
    }
});

document.getElementById('prev-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentLightboxImages.length > 0) {
        currentImageIndex = (currentLightboxImages.length + currentImageIndex - 1) % currentLightboxImages.length;
        document.getElementById('lightbox-img').src = currentLightboxImages[currentImageIndex];
    }
});

document.getElementById('lightbox-img').addEventListener('error', function() {
    // Si ocurre un error y no se trata de la primera imagen, mostramos la primera
    if (currentLightboxImages.length > 0 && currentImageIndex !== 0) {
        currentImageIndex = 0;
        this.src = currentLightboxImages[0];
    }
});

function closeLightbox(event) {
    if (event.target === event.currentTarget || event.target.classList.contains('close')) {
        document.getElementById('lightbox').style.display = 'none';
    }
}

// Función para mostrar el modal de información del producto
function mostrarInfoModal(nombreProducto, descripcion, tamano) {
    const modal = document.getElementById('infoModal');
    const modalTitle = document.getElementById('infoModalTitle');
    const modalBody = document.getElementById('infoModalBody');
    
    // Configurar el título
    modalTitle.textContent = nombreProducto;
    
    // Construir el contenido del modal
    let contenido = '';
    
    if (descripcion && descripcion.trim() !== '') {
        contenido += `
            <div class="info-modal-section">
                <p>${descripcion}</p>
            </div>
        `;
    }
    
    if (tamano && tamano.trim() !== '') {
        contenido += `
            <div class="info-modal-section">
                <h4>Tamaño (cm)</h4>
                <p>${tamano}</p>
            </div>
        `;
    }
    
    modalBody.innerHTML = contenido;
    
    // Mostrar el modal
    modal.classList.add('show');
}

// Función para cerrar el modal de información
function closeInfoModal(event) {
    const modal = document.getElementById('infoModal');
    
    // Cerrar si se hace click fuera del contenido o si no hay evento (llamada directa)
    if (!event || event.target === event.currentTarget) {
        modal.classList.remove('show');
    }
}

function actualizarCarrito() {
    const cartList = document.getElementById('cart-list');
    const cartFloatBtn = document.getElementById('cartFloatBtn');
    const cartBadge = document.getElementById('cartBadge');
    // Puede haber más de uno: el del header en escritorio y el de la barra
    // inferior en móvil (solo uno está visible por vez, pero ambos se mantienen
    // al día para que no queden contadores desfasados al cambiar el ancho)
    const badgesNav = document.querySelectorAll('.js-badge-carrito');

    cartList.innerHTML = '';

    const resumen = calcularResumenCarrito();
    const totalUnidades  = resumen.unidades;
    const totalMonto     = resumen.totalBruto;
    const aplicaDescuento = resumen.aplicaDescuento;
    const montoDescuento = resumen.montoDescuento;
    const totalFinal     = resumen.totalFinal;

    const formatearMonto = (n) => '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

    const cartTotalAmount = document.getElementById('cartTotalAmount');
    if (cartTotalAmount) {
        cartTotalAmount.textContent = formatearMonto(totalFinal);
    }

    const cartDiscount = document.getElementById('cartDiscount');
    const cartDiscountAmount = document.getElementById('cartDiscountAmount');
    const cartDiscountNote = document.getElementById('cartDiscountNote');
    const cartTotalOriginal = document.getElementById('cartTotalOriginal');
    if (cartDiscount && cartDiscountAmount && cartTotalOriginal) {
        if (aplicaDescuento) {
            cartDiscount.style.display = 'flex';
            cartDiscountAmount.textContent = '-' + formatearMonto(montoDescuento);
            cartTotalOriginal.textContent = formatearMonto(totalMonto);
            if (cartDiscountNote) cartDiscountNote.style.display = 'block';
        } else {
            cartDiscount.style.display = 'none';
            cartTotalOriginal.textContent = '';
            if (cartDiscountNote) cartDiscountNote.style.display = 'none';
        }
    }

    if (carrito.length === 0) {
        // Ocultar botón flotante y badge si está vacío
        if (cartFloatBtn) cartFloatBtn.style.display = 'none';
        // Cerrar el carrito expandido si está abierto
        const cartContainer = document.getElementById('cartContainer');
        if (cartContainer) {
            cartContainer.classList.remove('active');
            if (typeof cartExpanded !== 'undefined') cartExpanded = false;
            // Este camino no pasa por toggleCart(), así que hay que apagar a mano
            // las dos cosas que aquella función deja encendidas: el velo que el
            // carrito comparte con los paneles (sin esto la pantalla queda
            // velada en móvil) y el resaltado del ítem "Carrito".
            const backdrop = document.getElementById('sheetBackdrop');
            if (backdrop) backdrop.classList.remove('active');
            if (typeof window.sincronizarTabCarrito === 'function') window.sincronizarTabCarrito();
        }
        // Carrito vacío: el próximo artículo vuelve a ser "el primero" y se pregunta de nuevo
        if (!modoEdicion && tipoEntrega) {
            limpiarTipoEntrega();
        }
    } else {
        // Mostrar botón flotante si hay items
        if (cartFloatBtn) cartFloatBtn.style.display = 'flex';
    }

    // Fila con el tipo de entrega elegido (con opción de cambiarlo)
    pintarEntregaEnCarrito();

    // Actualizar badge
    if (cartBadge) {
        cartBadge.textContent = totalUnidades;
    }

    // Mismo contador en los accesos de navegación, que son la vía real al
    // carrito (el botón flotante quedó oculto). Con el carrito vacío el globo
    // desaparece en lugar de mostrar un 0.
    badgesNav.forEach(badge => {
        const previo = badge.textContent;
        badge.textContent = totalUnidades;
        badge.style.display = totalUnidades > 0 ? 'flex' : 'none';

        // Latido sólo cuando la cifra cambia: actualizarCarrito() también corre
        // al filtrar, paginar o cambiar la entrega, y reanimar en cada repintado
        // dejaría el globo latiendo solo.
        if (totalUnidades > 0 && String(totalUnidades) !== previo) {
            badge.classList.remove('is-pop');
            void badge.offsetWidth;   // fuerza el reflow que reinicia la animación
            badge.classList.add('is-pop');
        }
    });

    // Renderizar items con botón de eliminar
    carrito.forEach((item, index) => {
        let li = document.createElement('li');
        li.style.position = 'relative';
        li.style.paddingRight = '35px';
        
        const precioUnitItem = precioUnitarioCarrito(item);
        const precioUnitFmt = '$' + Math.round(precioUnitItem).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        const conOferta = ofertaAplicadaEnCarrito(item);
        // Artículo en oferta pero con envío: se cobra lista y se avisa por qué
        const ofertaNoAplica = ofertasActivas() && !conOferta && parsearMonto(item.precioOferta) > 0;

        const itemInfo = document.createElement('div');
        itemInfo.className = 'cart-item-info';
        // Nombre en una línea; precio unitario y cantidad debajo
        itemInfo.innerHTML = `
            <strong class="cart-item-nombre">${item.nombre}</strong>
            <span class="cart-item-meta">
                ${conOferta ? '<span class="cart-item-oferta">Oferta</span>' : ''}
                <span class="cart-item-precio${conOferta ? ' es-oferta' : ''}">${precioUnitFmt}</span>
                <span class="cart-item-cantidad">x${item.cantidad}</span>
            </span>
            ${ofertaNoAplica ? `<span class="cart-item-nota-oferta">Oferta de $${item.precioOferta} ${escaparHTML(textoOferta('ofertaNotaCarrito', 'solo retirando en el local y abonando en efectivo.'))}</span>` : ''}
        `;
        
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'cart-item-delete';
        deleteBtn.innerHTML = '<i class="fas fa-times"></i>';
        deleteBtn.onclick = function() {
            eliminarItemCarrito(index);
        };
        
        li.appendChild(itemInfo);
        li.appendChild(deleteBtn);
        cartList.appendChild(li);
    });
}

// Muestra en el panel del carrito la entrega elegida, con la opción de cambiarla.
// En modo edición no aplica: el pedido original ya define cómo se entrega.
function pintarEntregaEnCarrito() {
    const fila = document.getElementById('cartEntrega');
    if (!fila) return;

    if (modoEdicion || carrito.length === 0 || !tipoEntrega) {
        fila.style.display = 'none';
        return;
    }

    const datos = {
        envio:  { icono: 'fa-truck', titulo: 'Envío' },
        retiro: { icono: 'fa-store', titulo: `Retiro en ${datosSucursalRetiro().nombre}` }
    }[tipoEntrega];

    const icono = document.getElementById('cartEntregaIcono');
    const texto = document.getElementById('cartEntregaTexto');
    if (icono) icono.className = `fas ${datos.icono}`;
    if (texto) texto.textContent = datos.titulo;

    fila.style.display = 'flex';
}

// Función para eliminar un item individual del carrito
function eliminarItemCarrito(index) {
    const itemEliminado = carrito[index];
    
    // Buscar la tarjeta del producto en el catálogo
    const cards = document.querySelectorAll('.card');
    cards.forEach(card => {
        const nombreProducto = card.querySelector('h3')?.textContent;
        if (nombreProducto === itemEliminado.nombre) {
            const btnCarrito = card.querySelector('.btn-agregar-carrito');
            const quantityContainer = card.querySelector('input[type="number"]')?.parentElement;
            const cantidadInput = card.querySelector('input[type="number"]');
            
            if (btnCarrito && quantityContainer && cantidadInput) {
                // Resetear valor del input
                cantidadInput.value = '1';
                
                // Ocultar controles de cantidad
                quantityContainer.style.display = 'none';
                quantityContainer.style.opacity = '0';
                quantityContainer.style.transform = 'scale(0.8)';
                
                // Mostrar botón de carrito original
                btnCarrito.style.display = 'block';
                btnCarrito.style.opacity = '1';
                btnCarrito.style.transform = 'scale(1)';
                
                // Restaurar estilos del botón
                btnCarrito.style.background = '';
                btnCarrito.style.color = '';
                btnCarrito.style.border = '';
            }
        }
    });
    
    // Eliminar el item del carrito
    carrito.splice(index, 1);

    // Actualizar carrito y localStorage
    actualizarCarrito();
    guardarCarritoLocal();

    // En modo edición, guardar automáticamente en Firebase
    if (modoEdicion && pedidoEditId) {
        guardarCarritoEnPedido();
    }
}

// Pide el correo de confirmación al Apps Script de HomePoint. Sólo viaja el id:
// el destinatario y el texto los resuelve el script leyendo el pedido. Si falla,
// el pedido ya quedó registrado y el modal simplemente no menciona el correo.
// Sin Content-Type propio: como text/plain el navegador no hace la consulta
// previa de CORS, que Apps Script no sabe contestar. keepalive permite que el
// pedido salga aunque el cliente pase enseguida a "Ver mi pedido".
function enviarCorreoConfirmacion(pedidoId, email) {
    const url = typeof CORREO_PEDIDO_URL === 'string' ? CORREO_PEDIDO_URL : '';
    if (!url || !email) return;

    fetch(url, {
        method: 'POST',
        body: JSON.stringify({ accion: 'confirmacion', pedidoId }),
        keepalive: true
    })
        .then(respuesta => respuesta.json())
        .then(resultado => {
            if (!resultado.ok) throw new Error(resultado.error);
            const aviso = document.getElementById('exitoCorreo');
            if (!aviso) return; // el cliente ya cerró el modal
            aviso.textContent = `Te enviamos un correo a ${email}.`;
            aviso.hidden = false;
        })
        .catch(error => console.error('No se pudo enviar el correo de confirmación:', error));
}

// Modal final del checkout · confirma el pedido y le muestra al cliente dónde
// consultarlo. El email se menciona sólo si el envío se confirma (ver
// enviarCorreoConfirmacion); la vía principal desde el catálogo es
// el botón "Pedidos" (barra inferior en móvil, navegación del header en
// escritorio), así que el modal lo dibuja incrustado en la frase —la réplica se
// reconoce antes que la palabra— y al cerrarse enciende el botón real con
// resaltarBotonPedidos(). Además el modal entra desplegándose desde ese botón
// (ver anclarModalEnBotonPedidos) y se repliega sobre él al cerrarse.
// Los estilos están en catalogo.html, sección 13.1.
function mostrarModalPedidoConfirmado(pedidoId) {
    // Elimina cualquier modal previo
    let modalExistente = document.getElementById('pedido-confirmado-modal');
    if (modalExistente) {
        modalExistente.remove();
    }

    let overlay = document.createElement('div');
    overlay.id = 'pedido-confirmado-modal';
    overlay.className = 'modal';
    overlay.style.display = 'flex';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'exitoTitulo');
    overlay.innerHTML = `
        <div class="modal-content exito-modal">
            <button type="button" class="modal-close" id="cerrarExitoBtn" aria-label="Cerrar">
                <i class="fas fa-xmark" aria-hidden="true"></i>
            </button>

            <div class="exito-cabecera">
                <div class="exito-sello" aria-hidden="true">
                    <svg viewBox="0 0 24 24"><path class="exito-tilde" d="M5 12.6 L10 17.6 L19 6.8"/></svg>
                </div>
                <h2 id="exitoTitulo">¡Pedido confirmado!</h2>
                <p>Lo recibimos y ya está en verificación. Pronto nos pondremos en contacto con vos.</p>
                <p id="exitoCorreo" aria-live="polite" hidden></p>
            </div>

            <div class="exito-cuerpo">
                <div class="exito-guia">
                    <span class="exito-guia-titulo">
                        <i class="fas fa-location-arrow" aria-hidden="true"></i> Dónde seguirlo
                    </span>
                    <p>
                        Entrá cuando quieras a
                        <span class="exito-chip"><i class="fas fa-receipt" aria-hidden="true"></i>Pedidos<span class="exito-chip-punto" aria-hidden="true"></span></span>
                        y vas a ver el detalle, el estado y el total de tu pedido.
                    </p>
                    <div class="exito-donde">
                        <i class="fas fa-arrow-down-long exito-solo-movil" aria-hidden="true"></i>
                        <i class="fas fa-arrow-up-long exito-solo-escritorio" aria-hidden="true"></i>
                        <span class="exito-solo-movil">Lo tenés en la barra de abajo, a la derecha.</span>
                        <span class="exito-solo-escritorio">Lo tenés arriba, en el menú del catálogo.</span>
                    </div>
                </div>

                <div class="exito-acciones">
                    <button type="button" id="verPedidoBtnConfirmado" class="btn-primary">
                        <i class="fas fa-receipt" aria-hidden="true"></i> Ver mi pedido
                    </button>
                    <button type="button" id="seguirComprandoBtn" class="btn-secondary">
                        <i class="fas fa-arrow-left" aria-hidden="true"></i> Seguir comprando
                    </button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    // El anclaje va después de insertarlo: recién en el documento el panel tiene
    // medidas con las que calcular desde dónde crece.
    const panel = overlay.querySelector('.exito-modal');
    anclarModalEnBotonPedidos(panel);

    // Botón para ver el pedido - redirige directamente
    document.getElementById('verPedidoBtnConfirmado').onclick = function() {
        window.location.href = `pedidos.html?id=${pedidoId}&v=${PEDIDOS_VERSION}`;
    };

    // Cerrar por la X, por "Seguir comprando" o por el velo termina siempre en
    // el mismo gesto: el modal se repliega sobre el botón del que salió y, una
    // vez fuera de la pantalla, ese botón queda señalado. La bandera evita que
    // dos cierres seguidos (la X y el velo en el mismo gesto) encadenen dos
    // resaltados.
    let cerrando = false;
    function cerrarModalExito() {
        if (cerrando) return;
        cerrando = true;

        overlay.classList.add('is-cerrando');
        panel.classList.add('is-cerrando');

        // Acompaña a exito-plegar / fadeOut (.26s en catalogo.html, sección
        // 13.1): si cambia la duración de una, cambiar la de la otra.
        setTimeout(function() {
            overlay.remove();
            resaltarBotonPedidos();
        }, 260);
    }

    document.getElementById('cerrarExitoBtn').addEventListener('click', cerrarModalExito);
    document.getElementById('seguirComprandoBtn').addEventListener('click', cerrarModalExito);
    overlay.addEventListener('mousedown', function(e) {
        if (e.target === overlay) cerrarModalExito();
    });
}

// Hace que el modal se despliegue desde el botón "Pedidos" en vez de aparecer
// en el centro de la nada: le escribe al panel un transform-origin ubicado en el
// centro del botón (en coordenadas relativas al propio panel, que es lo que
// espera la propiedad), y la animación exito-desplegar hace el resto.
// La posición se mide en el momento y no se fija por media query porque el botón
// cambia de lugar según el dispositivo: barra inferior en móvil, navegación del
// header en escritorio. Se toma el primero que esté realmente a la vista
// —getClientRects() queda vacío para el que el CSS oculta—; si no hay ninguno,
// el modal cae en la entrada estándar de los modales.
function anclarModalEnBotonPedidos(panel) {
    const boton = Array.from(document.querySelectorAll('[data-accion="pedidos"]'))
        .find(b => b.getClientRects().length > 0);

    if (!boton) {
        panel.classList.add('exito-sin-ancla');
        return;
    }

    const caja = boton.getBoundingClientRect();
    const marco = panel.getBoundingClientRect();   // sin transformar: el estado base del panel no anima

    panel.style.transformOrigin =
        (caja.left + caja.width / 2 - marco.left) + 'px ' +
        (caja.top + caja.height / 2 - marco.top) + 'px';
    panel.classList.add('exito-desde-boton');
}

// Enciende el botón "Pedidos" real —el de la barra inferior y el del header
// comparten data-accion, así que se marcan los dos y siempre queda señalado el
// que esté a la vista— y lo apaga solo. La espera acompaña a la animación de
// .is-destacado (catalogo.html, sección 13.1: 1.3s × 3): si cambia una, cambiar
// la otra, o la clase queda puesta sin nada que mostrar.
function resaltarBotonPedidos() {
    const botones = document.querySelectorAll('[data-accion="pedidos"]');
    if (!botones.length) return;

    botones.forEach(b => b.classList.add('is-destacado'));
    setTimeout(function() {
        botones.forEach(b => b.classList.remove('is-destacado'));
    }, 4000);
}

// Umbral a partir del cual el mensaje pasa a formato compacto, para que la URL
// de WhatsApp no quede tan larga que la app termine truncándola.
const WHATSAPP_MSG_MAX_CHARS = 1500;

// Arma el texto del pedido de retiro que el cliente nos envía por WhatsApp.
function construirMensajeWhatsAppRetiro() {
    const SEPARADOR = '─────────────────';

    const encabezado = ['🛒 *NUEVO PEDIDO - RETIRO*', ''];
    encabezado.push(`👤 *Cliente:* ${datosExtraCliente.nombre || 'Sin nombre'}`);
    if (datosExtraCliente.telefono) {
        encabezado.push(`📞 ${datosExtraCliente.telefono}`);
    }
    encabezado.push('', SEPARADOR, '*ARTÍCULOS*', '');

    const pie = ['', SEPARADOR];

    // Formato detallado: una línea por dato, más fácil de leer
    const detallado = [];
    carrito.forEach((item, i) => {
        detallado.push(`${i + 1}. ${item.nombre}`);
        if (item.codigo) detallado.push(`   Cód: ${item.codigo}`);
        if (ofertaAplicadaEnCarrito(item)) detallado.push(`   🏷️ OFERTA $${item.precioOferta} c/u (efectivo)`);
        detallado.push(`   Cantidad: ${item.cantidad}`, '');
    });
    detallado.pop(); // quitar la línea en blanco sobrante del último ítem

    const mensaje = [...encabezado, ...detallado, ...pie].join('\n');
    if (mensaje.length <= WHATSAPP_MSG_MAX_CHARS) return mensaje;

    // Formato compacto: una línea por artículo para pedidos grandes
    const compacto = carrito.map((item, i) => {
        const codigo = item.codigo ? ` (${item.codigo})` : '';
        const oferta = ofertaAplicadaEnCarrito(item) ? ` · OFERTA $${item.precioOferta}` : '';
        return `${i + 1}. ${item.cantidad} x ${item.nombre}${codigo}${oferta}`;
    });
    return [...encabezado, ...compacto, ...pie].join('\n');
}

// Modal final del pedido de retiro: ofrece el enlace para enviarlo por WhatsApp.
function mostrarModalPedidoWhatsApp(mensaje) {
    // Elimina cualquier modal previo
    let modalExistente = document.getElementById('pedido-whatsapp-modal');
    if (modalExistente) {
        modalExistente.remove();
    }

    const sucursal = datosSucursalRetiro();
    const enlaceWhatsApp = `${sucursal.whatsappUrl}&text=${encodeURIComponent(mensaje)}`;

    let overlay = document.createElement('div');
    overlay.id = 'pedido-whatsapp-modal';
    overlay.className = 'modal';
    overlay.style.display = 'flex';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:450px;position:relative;">
            <div class="modal-header">
                <h2 style='margin:0;'><i class="fas fa-check-circle"></i> ¡Tu pedido está listo!</h2>
                <p style='margin:8px 0 0 0;'>Solo falta que nos lo envíes</p>
            </div>
            <div class="modal-body" style="padding:30px; text-align:center;">
                <div style="background:#f0f9f0;border-radius:12px;padding:20px;margin-bottom:20px;">
                    <i class="fab fa-whatsapp" style="font-size:3em;color:#25D366;margin-bottom:15px;"></i>
                    <p style="margin:0;color:#333;line-height:1.6;">
                        Tocá el botón para enviarnos el pedido por WhatsApp.
                        Un representante te va a responder para coordinar el retiro.
                    </p>
                </div>
                <a id="enviarWhatsAppBtn" href="${enlaceWhatsApp}" target="_blank" rel="noopener"
                   class="btn-primary" style="width:100%;margin:0;box-sizing:border-box;text-decoration:none;background: linear-gradient(135deg, #25D366 0%, #1da851 100%);box-shadow: 0 4px 12px rgba(37, 211, 102, 0.3);">
                    <i class="fab fa-whatsapp"></i> Enviar por WhatsApp
                </a>
                <p style="margin:15px 0 0 0;color:#888;font-size:0.85em;line-height:1.5;">
                    Si el botón no abre WhatsApp, escribinos al<br><strong>${sucursal.telefono}</strong>
                </p>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    // El carrito se vacía recién al enviar: si cierra el modal sin hacerlo, no pierde la carga
    document.getElementById('enviarWhatsAppBtn').addEventListener('click', function() {
        limpiarCarrito(); // al quedar vacío también olvida el tipo de entrega
        datosExtraCliente = {};
        overlay.remove();
    });

    // Cerrar al hacer click fuera del modal
    overlay.onclick = function(event) {
        if (event.target === overlay) {
            overlay.remove();
        }
    };
}

function limpiarCarrito() {
    carrito = [];
    
    // Restaurar todos los controles a su estado original
    document.querySelectorAll('.card').forEach(card => {
        const btnCarrito = card.querySelector('.btn-agregar-carrito');
        const quantityContainer = card.querySelector('input[type="number"]')?.parentElement;
        const cantidadInput = card.querySelector('input[type="number"]');
        
        if (btnCarrito && quantityContainer && cantidadInput) {
            // Resetear valor del input
            cantidadInput.value = '1';
            
            // Ocultar controles de cantidad
            quantityContainer.style.display = 'none';
            quantityContainer.style.opacity = '0';
            quantityContainer.style.transform = 'scale(0.8)';
            
            // Mostrar botón de carrito original
            btnCarrito.style.display = 'block';
            btnCarrito.style.opacity = '1';
            btnCarrito.style.transform = 'scale(1)';
            
            // Restaurar estilos del botón
            btnCarrito.style.background = '';
            btnCarrito.style.color = '';
            btnCarrito.style.border = '';
        }
    });
    
    // Actualizar el carrito (esto ocultará el botón flotante automáticamente)
    actualizarCarrito();
    guardarCarritoLocal();
}

// Resumen del carrito en un solo lugar: unidades, total y descuento.
// El descuento del 10% corre solo en envíos, con total > $200.000 y 5 o más
// unidades. Lo consumen actualizarCarrito() (para pintar el panel),
// calcularTotalCarrito() (validación del monto mínimo) y el registro del último
// pedido, así la cifra que se guarda es la misma que vio el cliente en pantalla.
function calcularResumenCarrito() {
    // Valores del Panel Catálogos HomePoint, con los actuales como respaldo
    const UMBRAL_DESCUENTO = cmsValor('condiciones.descuento.umbral', 200000);
    const UMBRAL_UNIDADES = cmsValor('condiciones.descuento.unidades', 5);
    const PORCENTAJE_DESCUENTO = cmsValor('condiciones.descuento.porcentaje', 10) / 100;
    const DESCUENTO_HABILITADO = cmsValor('condiciones.descuento.habilitado', true);

    const unidades = carrito.reduce((sum, item) => sum + item.cantidad, 0);

    const totalBruto = carrito.reduce((sum, item) => {
        const precioUnit = precioUnitarioCarrito(item);
        return sum + precioUnit * item.cantidad;
    }, 0);

    const aplicaDescuento = DESCUENTO_HABILITADO
        && entregaConDescuento()
        && totalBruto > UMBRAL_DESCUENTO
        && unidades >= UMBRAL_UNIDADES;
    const montoDescuento = aplicaDescuento ? totalBruto * PORCENTAJE_DESCUENTO : 0;

    return {
        unidades: unidades,
        totalBruto: totalBruto,
        aplicaDescuento: aplicaDescuento,
        montoDescuento: montoDescuento,
        totalFinal: totalBruto - montoDescuento
    };
}

// Función para calcular el total del carrito en pesos (sin descuento aplicado:
// el monto mínimo de pedido se evalúa sobre el valor de lista)
function calcularTotalCarrito() {
    return calcularResumenCarrito().totalBruto;
}

// Modal de notificación de monto mínimo de pedido.
// El HTML no lleva estilos inline: usa las mismas piezas que los modales del
// documento (.modal-header oscuro, .modal-body, .modal-footer, .btn-primary) y
// las clases .minimo-* de la sección 13 del CSS, así hereda los tokens y el modo
// oscuro en lugar de traer su propia paleta.
function mostrarModalMontoMinimo() {
    // Elimina cualquier modal previo
    let modalExistente = document.getElementById('monto-minimo-modal');
    if (modalExistente) {
        modalExistente.remove();
    }

    const minimoMonto = cmsValor('condiciones.minimo.monto', 50000);
    const minimoUnidades = cmsValor('condiciones.minimo.unidades', 0);
    const minimoUnidadesHTML = minimoUnidades > 0 ? `
                <div class="minimo-destacado" style="margin-top:10px;">
                    <i class="fas fa-boxes-stacked" aria-hidden="true"></i>
                    <span class="minimo-texto">
                        <span class="minimo-label">Cantidad mínima</span>
                        <span class="minimo-monto">${minimoUnidades} unidades</span>
                    </span>
                </div>` : '';

    let overlay = document.createElement('div');
    overlay.id = 'monto-minimo-modal';
    overlay.className = 'modal';
    overlay.style.display = 'flex';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:440px;">
            <button type="button" id="cerrarMontoMinimoX" class="modal-close" aria-label="Cerrar">
                <i class="fas fa-times" aria-hidden="true"></i>
            </button>
            <div class="modal-header">
                <h2><i class="fas fa-truck" aria-hidden="true"></i> Monto mínimo para envíos</h2>
                <p>Tu pedido todavía no alcanza el mínimo para despacharlo</p>
            </div>
            <div class="modal-body">
                <div class="minimo-destacado">
                    <i class="fas fa-wallet" aria-hidden="true"></i>
                    <span class="minimo-texto">
                        <span class="minimo-label">Compra mínima con envío</span>
                        <span class="minimo-monto">$${Math.round(minimoMonto).toLocaleString('es-AR')}</span>
                    </span>
                </div>${minimoUnidadesHTML}
                <p class="minimo-nota">
                    Agregá más artículos para alcanzar el mínimo y seguir con tu pedido.
                    Si preferís retirar en el showroom, <strong>no hay mínimo de compra</strong>.
                </p>
            </div>
            <div class="modal-footer">
                <div>
                    <button type="button" id="cerrarMontoMinimoBtn" class="btn-primary">
                        <i class="fas fa-check" aria-hidden="true"></i> Entendido
                    </button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    // Botones para cerrar el modal
    document.getElementById('cerrarMontoMinimoBtn').onclick = function() {
        overlay.remove();
    };
    document.getElementById('cerrarMontoMinimoX').onclick = function() {
        overlay.remove();
    };

    // Cerrar al hacer click fuera del modal
    overlay.onclick = function(event) {
        if (event.target === overlay) {
            overlay.remove();
        }
    };
}

// Modal que informa los artículos quitados o ajustados por falta de stock
function mostrarModalStockAjustado(conflictos, onCerrar) {
    let modalExistente = document.getElementById('stock-ajustado-modal');
    if (modalExistente) {
        modalExistente.remove();
    }

    const filasHtml = conflictos.map(c => {
        if (c.tipo === 'sin_stock') {
            return `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #ffe0b2;color:#333;font-size:0.95em;">
                    <span style="text-align:left;">${c.nombre}</span>
                    <strong style="color:#f44336;white-space:nowrap;">NO DISPONIBLE</strong>
                </div>`;
        }
        return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-top:1px solid #ffe0b2;color:#333;font-size:0.95em;">
                <span style="text-align:left;">${c.nombre}</span>
                <strong style="color:#ff9800;white-space:nowrap;">Ajustado a ${c.stockDisponible} u.</strong>
            </div>`;
    }).join('');

    let overlay = document.createElement('div');
    overlay.id = 'stock-ajustado-modal';
    overlay.className = 'modal';
    overlay.style.display = 'flex';
    overlay.innerHTML = `
        <div class="modal-content" style="max-width:450px;position:relative;">
            <div class="modal-header" style="background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%);">
                <h2 style='margin:0;'><i class="fas fa-exclamation-triangle"></i> Stock actualizado</h2>
                <p style='margin:8px 0 0 0;'>Algunos artículos ya no están disponibles</p>
            </div>
            <div class="modal-body" style="padding:30px;">
                <div style="background:#fff3e0;border-radius:12px;padding:16px 20px;margin-bottom:20px;">
                    <p style="margin:0 0 4px 0;color:#333;font-size:0.95em;line-height:1.5;">
                        Ajustamos tu carrito según el stock disponible en este momento. Revisá los cambios y volvé a confirmar tu pedido:
                    </p>
                    ${filasHtml}
                </div>
                <button id="cerrarStockAjustadoBtn" class="btn-primary" style="width:100%;margin:0;background: linear-gradient(135deg, #ff9800 0%, #f57c00 100%);box-shadow: 0 4px 12px rgba(255, 152, 0, 0.3);">
                    <i class="fas fa-check"></i> Entendido
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const cerrar = () => {
        overlay.remove();
        if (typeof onCerrar === 'function') onCerrar();
    };

    document.getElementById('cerrarStockAjustadoBtn').onclick = cerrar;
    overlay.onclick = function(event) {
        if (event.target === overlay) cerrar();
    };
}

// Re-consulta la hoja de Google Sheets y valida el carrito contra el stock más reciente.
// Devuelve una promesa que resuelve a:
//   { estado: 'ok' }                              -> todo el carrito tiene stock suficiente
//   { estado: 'conflictos', conflictos: [...] }   -> hay ítems sin stock o con cantidad excedida
//   { estado: 'error' }                           -> falló la consulta de stock (no se debe enviar)
// Cada conflicto: { nombre, tipo: 'sin_stock' | 'ajustado', cantidadPedida, stockDisponible }
function validarStockCarrito() {
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${GOOGLE_SHEETS_CONFIG.SPREADSHEET_ID}/values/${GOOGLE_SHEETS_CONFIG.RANGO}?key=${GOOGLE_SHEETS_CONFIG.API_KEY}`;
    return fetch(url)
        .then(response => {
            if (!response.ok) throw new Error(`Error al acceder a la API: ${response.statusText}`);
            return response.json();
        })
        .then(data => {
            const filas = (data.values || []).filter(item => (item[3] || '').toString().trim() !== '');

            // Mapas de stock fresco: por código (item[2]) y por nombre (item[3]) como respaldo
            const stockPorCodigo = new Map();
            const stockPorNombre = new Map();
            filas.forEach(item => {
                const stock = getStockDe(item);
                const codigo = (item[2] || '').toString().trim();
                const nombre = (item[3] || '').toString().trim();
                if (codigo) stockPorCodigo.set(codigo, stock);
                if (nombre) stockPorNombre.set(nombre, stock);
            });

            const conflictos = [];
            carrito.forEach(cartItem => {
                const codigo = (cartItem.codigo || '').toString().trim();
                let stockDisponible;
                if (codigo && stockPorCodigo.has(codigo)) {
                    stockDisponible = stockPorCodigo.get(codigo);
                } else if (stockPorNombre.has(cartItem.nombre)) {
                    stockDisponible = stockPorNombre.get(cartItem.nombre);
                } else {
                    // El artículo ya no figura en la hoja: tratarlo como sin stock
                    stockDisponible = 0;
                }

                if (stockDisponible <= 0) {
                    conflictos.push({
                        nombre: cartItem.nombre,
                        tipo: 'sin_stock',
                        cantidadPedida: cartItem.cantidad,
                        stockDisponible: 0
                    });
                } else if (cartItem.cantidad > stockDisponible) {
                    conflictos.push({
                        nombre: cartItem.nombre,
                        tipo: 'ajustado',
                        cantidadPedida: cartItem.cantidad,
                        stockDisponible: stockDisponible
                    });
                }
            });

            return conflictos.length === 0
                ? { estado: 'ok' }
                : { estado: 'conflictos', conflictos };
        })
        .catch(error => {
            console.error('Error al validar el stock del carrito:', error);
            return { estado: 'error' };
        });
}

// Aplica al carrito los ajustes detectados por validarStockCarrito:
// elimina los ítems sin stock y clampa las cantidades excedidas.
function aplicarAjustesStock(conflictos) {
    conflictos.forEach(c => {
        if (c.tipo === 'sin_stock') {
            const idx = carrito.findIndex(it => it.nombre === c.nombre);
            if (idx !== -1) carrito.splice(idx, 1);
        } else if (c.tipo === 'ajustado') {
            const it = carrito.find(it => it.nombre === c.nombre);
            if (it) it.cantidad = c.stockDisponible;
        }
    });
    actualizarCarrito();
    sincronizarCardsConCarrito();
    if (modoEdicion && pedidoEditId) {
        guardarCarritoEnPedido();
    } else {
        guardarCarritoLocal();
    }
}

// Arranca el checkout con la entrega ya elegida (se pide al agregar el primer artículo).
// El flujo se bifurca en continuarConEnvio() / continuarConRetiro().
function enviarPedido() {
    if (carrito.length === 0) {
        alert('El carrito está vacío. Agrega productos antes de continuar.');
        return;
    }

    // En modo edición el pedido original ya define su entrega
    // (enviarPedidoFinal valida el stock antes de escribir en Firebase)
    if (modoEdicion) {
        enviarPedidoFinal();
        return;
    }

    // Respaldo: carritos restaurados de una sesión previa a este cambio, o modal cerrado sin elegir
    if (!tipoEntrega) {
        mostrarModalTipoEntrega(continuarCheckout);
        return;
    }

    continuarCheckout();
}

// Puerta final: revalida el stock contra la hoja justo antes de escribir en Firebase.
// Cubre tanto el pedido nuevo (tras completar el formulario) como el modo edición.
function enviarPedidoFinal() {
    if (carrito.length === 0 && !modoEdicion) {
        alert("El carrito está vacío.");
        return;
    }

    // El retiro no valida stock: el representante lo ajusta al responder por WhatsApp
    if (tipoEntrega === 'retiro') {
        _enviarPedidoFinalConfirmado();
        return;
    }

    validarStockCarrito().then(res => {
        if (res.estado === 'error') {
            alert('No pudimos verificar la disponibilidad de stock en este momento. Por favor, revisá tu conexión e intentá de nuevo.');
            return;
        }
        if (res.estado === 'conflictos') {
            aplicarAjustesStock(res.conflictos);
            mostrarModalStockAjustado(res.conflictos);
            return;
        }
        _enviarPedidoFinalConfirmado();
    });
}

// Procesa y escribe el pedido en Firebase. Solo debe llamarse tras validar el stock.
function _enviarPedidoFinalConfirmado() {
    // Si estamos en modo edición, los items ya se guardan automáticamente.
    // Solo forzar un guardado final y redirigir.
    if (modoEdicion && pedidoEditId) {
        // Cancelar cualquier debounce pendiente y guardar inmediatamente
        if (_guardarPedidoTimer) clearTimeout(_guardarPedidoTimer);

        const nombresEnCarrito = new Set(carrito.map(c => c.nombre));
        const itemsFinales = itemsOriginalesPedido
            .filter(it => !nombresEnCarrito.has(it.nombre))
            .map(it => ({ ...it }));

        carrito.forEach(sel => {
            const existeOriginal = itemsOriginalesPedido.find(it => it.nombre === sel.nombre);
            const item = {
                nombre: sel.nombre,
                cantidad: existeOriginal
                    ? existeOriginal.cantidad + sel.cantidad
                    : sel.cantidad,
                valorUSD: sel.precio,
                codigo: sel.codigo || '',
                categoria: sel.categoria || ''
            };
            if (existeOriginal?.valorU != null) item.valorU = existeOriginal.valorU;
            if (existeOriginal?.valorC != null) item.valorC = existeOriginal.valorC;
            itemsFinales.push(item);
        });

        db.ref('pedidos/' + pedidoEditId).update({
            items: itemsFinales,
            lastUpdated: Date.now()
        })
        .then(() => {
            alert('¡Artículos agregados exitosamente al pedido!');
            setTimeout(() => {
                window.location.replace(`pedidos.html?id=${pedidoEditId}&v=${PEDIDOS_VERSION}`);
            }, 300);
        })
        .catch(error => {
            console.error('Error al actualizar pedido:', error);
            alert('Error al actualizar el pedido: ' + error.message);
        });
        return;
    }
    
    // Lógica para pedidos nuevos - guardar en Firebase
    if (carrito.length === 0) {
        alert("El carrito está vacío.");
        return;
    }

    // El tipo de entrega se elige al cargar el carrito; sin él no se genera el pedido
    if (!tipoEntrega) {
        alert("Elegí cómo querés recibir tu pedido antes de confirmarlo.");
        return;
    }

    // Los pedidos de retiro no se registran en Firebase: se cierran por WhatsApp
    if (tipoEntrega === 'retiro') {
        mostrarModalPedidoWhatsApp(construirMensajeWhatsAppRetiro());
        return;
    }

    // Primero verificar si el cliente ya está registrado
    const emailCliente = datosExtraCliente.email || '';
    
    db.ref('clientes').orderByChild('email').equalTo(emailCliente.toLowerCase()).limitToFirst(1).once('value')
        .then(snap => {
            // Si el cliente no existe, registrarlo
            if (!snap.exists() && emailCliente) {
                return db.ref('clientes').push({
                    email: emailCliente.toLowerCase(),
                    nombre: datosExtraCliente.nombre || '',
                    telefono: datosExtraCliente.telefono || '',
                    localidad: datosExtraCliente.localidad || '',
                    direccion: datosExtraCliente.direccion || '',
                    provincia: datosExtraCliente.provincia || '',
                    dni: String(datosExtraCliente.dni || ''),
                    tipoCliente: datosExtraCliente.tipoCliente || 'mayorista',
                    registro: 'web'
                });
            }
            // Si ya existe, no hacer nada (continuar)
            return Promise.resolve();
        })
        .then(() => {
            // Ahora crear el pedido
            const pedidoRef = db.ref('pedidos').push();
            const pedidoId = pedidoRef.key;

            const pedidoObj = {
                id: pedidoId,
                timestamp: Date.now(),
                locked: false,
                createdby: "web",
                sucursal: '1',
                status: 'ABIERTO',
                // Transportista y sucursal elegidas en la confirmación (envios-ar.js):
                // { tipoEntrega, entrega, sucursalEnvio }, o nada si eligió "Lo decido
                // después" o es retiro. Va antes de cliente/items para no pisarlos.
                ...(window.EnviosAR ? EnviosAR.datosParaPedido() : {}),

                cliente: {
                    nombre: datosExtraCliente.nombre || '',
                    telefono: datosExtraCliente.telefono || '',
                    localidad: datosExtraCliente.localidad || '',
                    direccion: datosExtraCliente.direccion || '',
                    provincia: datosExtraCliente.provincia || '',
                    dni: String(datosExtraCliente.dni || ''),
                    email: datosExtraCliente.email || '',
                    tipoCliente: datosExtraCliente.tipoCliente || 'mayorista'
                },

                items: carrito.map(it => ({
                    nombre: it.nombre,
                    cantidad: it.cantidad,
                    valorUSD: it.precio,
                    codigo: it.codigo || '',
                    categoria: it.categoria || ''
                }))
            };

            return pedidoRef.set(pedidoObj).then(() => pedidoId);
        })
        .then((pedidoId) => {
            // Registrar el pedido en este navegador para el acceso rápido de la
            // barra inferior. Va antes de limpiarCarrito(): después el carrito
            // está vacío y ya no se podrían leer las unidades ni el total.
            const resumenPedido = calcularResumenCarrito();
            guardarUltimoPedidoLocal({
                id: pedidoId,
                email: datosExtraCliente.email || '',
                unidades: resumenPedido.unidades,
                total: resumenPedido.totalFinal
            });

            // Mostrar modal de confirmación
            mostrarModalPedidoConfirmado(pedidoId);

            // Correo de confirmación. Va después del modal, que es donde se
            // avisa que salió, y antes de vaciar los datos del cliente.
            enviarCorreoConfirmacion(pedidoId, datosExtraCliente.email);
            
            // Limpiar carrito y datos del cliente
            limpiarCarrito(); // al quedar vacío también olvida el tipo de entrega
            datosExtraCliente = {};
        })
        .catch(error => {
            console.error('Error al guardar pedido o cliente:', error);
            alert('Error al guardar el pedido: ' + error.message);
        });
}

document.addEventListener('DOMContentLoaded', function() {
    document.getElementById('marquee-text-1').innerHTML = MARQUEE_TEXT;
    document.getElementById('marquee-text-2').innerHTML = MARQUEE_TEXT;
    
    // Cargar el carrito guardado en localStorage
    cargarCarritoLocal();
});

// === Modo oscuro ===
// El tema del primer pintado ya lo resolvió el script inline del <head>: usa la
// elección manual guardada y, si no hay ninguna, la preferencia del sistema
// operativo. Acá sólo se sincroniza el ícono, se atiende el interruptor manual y
// se sigue al sistema en vivo mientras el usuario no haya elegido a mano.
const themeToggleBtn = document.getElementById('themeToggleBtn');
const themeToggleIcon = themeToggleBtn.querySelector('i');
const THEME_STORAGE_KEY = 'theme';
const consultaTemaSistema = window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

function temaGuardado() {
    try {
        return localStorage.getItem(THEME_STORAGE_KEY);
    } catch (e) {
        console.error('Error al leer el tema desde localStorage:', e);
        return null;
    }
}

function aplicarIconoTema(tema) {
    themeToggleIcon.classList.toggle('fa-moon', tema !== 'dark');
    themeToggleIcon.classList.toggle('fa-sun', tema === 'dark');
    const etiqueta = tema === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    themeToggleBtn.setAttribute('aria-label', etiqueta);
    themeToggleBtn.setAttribute('title', etiqueta);
}

// El modo claro es la ausencia del atributo, no un valor propio: así los
// selectores [data-theme="dark"] del CSS siguen siendo el único interruptor.
function aplicarTema(tema) {
    if (tema === 'dark') {
        document.documentElement.setAttribute('data-theme', 'dark');
    } else {
        document.documentElement.removeAttribute('data-theme');
    }
    aplicarIconoTema(tema);
}

aplicarIconoTema(document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

themeToggleBtn.addEventListener('click', function() {
    const nuevoTema = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    aplicarTema(nuevoTema);
    try {
        localStorage.setItem(THEME_STORAGE_KEY, nuevoTema);
    } catch (e) {
        console.error('Error al guardar el tema en localStorage:', e);
    }
});

// Si el usuario nunca eligió a mano, la página acompaña al sistema en tiempo
// real (Windows y Android cambian solos al anochecer, iOS y macOS igual). Una
// vez que tocó el interruptor, su elección manda y este listener no hace nada.
if (consultaTemaSistema) {
    const alCambiarTemaSistema = function(evento) {
        if (temaGuardado()) return;
        aplicarTema(evento.matches ? 'dark' : 'light');
    };

    if (typeof consultaTemaSistema.addEventListener === 'function') {
        consultaTemaSistema.addEventListener('change', alCambiarTemaSistema);
    } else if (typeof consultaTemaSistema.addListener === 'function') {
        // Safari < 14 (iOS 13 y anteriores) sólo tiene la API vieja.
        consultaTemaSistema.addListener(alCambiarTemaSistema);
    }
}

// === Menú Hamburguesa ===
const hamburgerBtn = document.getElementById('hamburgerBtn');
const hamburgerDropdown = document.getElementById('hamburgerDropdown');

// Toggle del menú hamburguesa
hamburgerBtn.addEventListener('click', function(e) {
    e.stopPropagation();
    hamburgerDropdown.classList.toggle('active');
});

// Cerrar el menú al hacer click fuera
document.addEventListener('click', function(e) {
    if (!hamburgerBtn.contains(e.target) && !hamburgerDropdown.contains(e.target)) {
        hamburgerDropdown.classList.remove('active');
    }
});

// Cerrar el menú al hacer click en un item
document.querySelectorAll('.hamburger-dropdown-item').forEach(item => {
    item.addEventListener('click', function() {
        hamburgerDropdown.classList.remove('active');
    });
});

// === Último Pedido ===
const ultimoPedidoBtn = document.getElementById('ultimoPedidoBtn');
const ultimoPedidoModal = document.getElementById('ultimoPedidoModal');
const closeUltimoPedidoModal = document.getElementById('closeUltimoPedidoModal');
const buscarUltimoPedidoBtn = document.getElementById('buscarUltimoPedidoBtn');
const ultimoPedidoEmailInput = document.getElementById('ultimoPedidoEmailInput');
const buscarBtnText = document.getElementById('buscarBtnText');
const buscarSpinner = document.getElementById('buscarSpinner');
const ultimoPedidoMensaje = document.getElementById('ultimoPedidoMensaje');

function mostrarMensajeBusqueda(tipo, texto) {
  const mensajeDiv = ultimoPedidoMensaje;
  const iconoElement = mensajeDiv.querySelector('.fas');
  const textoElement = mensajeDiv.querySelector('span');
  
  // Configurar estilos según el tipo
  if (tipo === 'error') {
    mensajeDiv.style.backgroundColor = '#fee';
    mensajeDiv.style.borderLeft = '4px solid #e53e3e';
    mensajeDiv.style.color = '#c53030';
    iconoElement.className = 'fas fa-exclamation-circle';
  } else if (tipo === 'success') {
    mensajeDiv.style.backgroundColor = '#e6ffed';
    mensajeDiv.style.borderLeft = '4px solid #48bb78';
    mensajeDiv.style.color = '#2f855a';
    iconoElement.className = 'fas fa-check-circle';
  } else if (tipo === 'info') {
    mensajeDiv.style.backgroundColor = '#e6f7ff';
    mensajeDiv.style.borderLeft = '4px solid #4299e1';
    mensajeDiv.style.color = '#2b6cb0';
    iconoElement.className = 'fas fa-info-circle';
  }
  
  textoElement.textContent = texto;
  mensajeDiv.style.display = 'flex';
  mensajeDiv.style.alignItems = 'center';
}

function ocultarMensajeBusqueda() {
  ultimoPedidoMensaje.style.display = 'none';
}

function setEstadoCargaBusqueda(cargando) {
  buscarUltimoPedidoBtn.disabled = cargando;
  buscarUltimoPedidoBtn.style.opacity = cargando ? '0.7' : '1';
  buscarUltimoPedidoBtn.style.cursor = cargando ? 'not-allowed' : 'pointer';
  buscarBtnText.style.display = cargando ? 'none' : 'inline';
  buscarSpinner.style.display = cargando ? 'block' : 'none';
  ultimoPedidoEmailInput.disabled = cargando;
}

ultimoPedidoBtn.addEventListener('click', function() {
  ultimoPedidoModal.style.display = 'flex';
  ultimoPedidoEmailInput.value = '';
  ocultarMensajeBusqueda();
  setTimeout(() => ultimoPedidoEmailInput.focus(), 100);
});

closeUltimoPedidoModal.addEventListener('click', function() {
  ultimoPedidoModal.style.display = 'none';
  ocultarMensajeBusqueda();
});

// Cerrar modal al hacer click fuera del contenido
ultimoPedidoModal.addEventListener('mousedown', function(e) {
  if (e.target === ultimoPedidoModal) {
    ultimoPedidoModal.style.display = 'none';
    ocultarMensajeBusqueda();
  }
});

buscarUltimoPedidoBtn.addEventListener('click', function() {
  const email = ultimoPedidoEmailInput.value.trim().toLowerCase();
  ocultarMensajeBusqueda();
  
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    mostrarMensajeBusqueda('error', 'Por favor, ingresá un email válido');
    ultimoPedidoEmailInput.focus();
    return;
  }
  
  setEstadoCargaBusqueda(true);
  
  // Buscar el último pedido por email
  db.ref('pedidos').orderByChild('cliente/email').equalTo(email).once('value')
    .then(snap => {
      setEstadoCargaBusqueda(false);
      
      if (!snap.exists()) {
        mostrarMensajeBusqueda('error', 'No se encontraron pedidos registrados con este email');
        return;
      }
      
      // Buscar el pedido con mayor timestamp
      let ultimo = null;
      snap.forEach(child => {
        const pedido = child.val();
        if (!ultimo || (pedido.timestamp > ultimo.timestamp)) {
          ultimo = pedido;
        }
      });
      
      if (ultimo && ultimo.id) {
        mostrarMensajeBusqueda('success', '¡Pedido encontrado! Redirigiendo...');
        setTimeout(() => {
          window.open(`pedidos.html?id=${ultimo.id}&v=${PEDIDOS_VERSION}`, '_blank');
          ultimoPedidoModal.style.display = 'none';
          ocultarMensajeBusqueda();
          ultimoPedidoEmailInput.value = '';
        }, 800);
      } else {
        mostrarMensajeBusqueda('error', 'No se encontraron pedidos registrados con este email');
      }
    })
    .catch(() => {
      setEstadoCargaBusqueda(false);
      mostrarMensajeBusqueda('error', 'Error al buscar el pedido. Por favor, intenta de nuevo');
    });
});

// Permitir Enter para buscar
ultimoPedidoEmailInput.addEventListener('keydown', function(e) {
  if (e.key === 'Enter') buscarUltimoPedidoBtn.click();
});

// Carrusel Pie de Página
document.addEventListener('DOMContentLoaded', function() {
    const carouselPieImages = document.getElementById('carousel-pie-images');
    if (carouselPieImages) {
        const slidesPie = carouselPieImages.querySelectorAll('.carousel-slide');
        let currentPieIndex = 0;

        function updateCarouselPie() {
            const offset = -currentPieIndex * 100;
            carouselPieImages.style.transform = `translateX(${offset}%)`;
        }

        if (slidesPie.length > 0) {
            setInterval(() => {
                currentPieIndex = (currentPieIndex + 1) % slidesPie.length;
                updateCarouselPie();
            }, 5000);
        }
    }
});

// --- Reglas de artículos: cambios en vivo desde el panel ---
let _firmaReglasArticulos = null;

function firmaReglasArticulos() {
    try {
        return window.HPCMS && typeof window.HPCMS.firmaReglasArticulos === 'function' ? window.HPCMS.firmaReglasArticulos() : '';
    } catch (e) { return ''; }
}

function escucharReglasArticulos() {
    _firmaReglasArticulos = firmaReglasArticulos();
    if (!window.HPCMS || typeof window.HPCMS.alCambiar !== 'function') return;
    // alCambiar corre en cada aplicación del panel y una vez por minuto (vigencias)
    window.HPCMS.alCambiar(() => {
        const firma = firmaReglasArticulos();
        if (firma === _firmaReglasArticulos) return;
        _firmaReglasArticulos = firma;
        reaplicarReglasArticulos();
    });
}

function reaplicarReglasArticulos() {
    if (!productosHoja.length) return;
    productos = productosHoja.filter(item => !articuloOculto(item));
    actualizarOpcionesCategorias();

    const pagina = currentPage;
    _redibujoSilencioso = true;
    try {
        if (aplicarFiltrosGlobal) aplicarFiltrosGlobal();
        else { datosFiltrados = productos; mostrarPagina(1, datosFiltrados); }
        const total = Math.max(1, Math.ceil(datosFiltrados.length / ITEMS_PER_PAGE));
        if (pagina > 1) mostrarPagina(Math.min(pagina, total), datosFiltrados);
    } finally {
        _redibujoSilencioso = false;
    }

    if (typeof pintarVitrinaOfertas === 'function') pintarVitrinaOfertas();
    refreshStockInfo();
    // Quita del carrito lo que quedó oculto o sin stock
    reconciliarCarritoConStock();
}

// Rearma el <select id="categorias"> con las categorías que quedan visibles
// (el panel lateral de categorías lo copia en cada apertura).
function actualizarOpcionesCategorias() {
    const select = document.getElementById('categorias');
    if (!select) return;
    const actual = select.value;
    const categorias = Array.from(new Set(productos.map(item => item[0])))
        .filter(c => c && String(c).trim() !== '')
        .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    Array.from(select.options).forEach(o => { if (o.value !== 'todos') o.remove(); });
    categorias.forEach(c => {
        const o = document.createElement('option');
        o.value = c;
        o.textContent = c;
        select.appendChild(o);
    });
    select.value = categorias.includes(actual) ? actual : 'todos';
}
