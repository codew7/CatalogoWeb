// ⚠️ Asegúrate de agregar este archivo a .gitignore para evitar subirlo a repositorios públicos.
const firebaseConfig = {
  apiKey: "AIzaSyA4fVBCRgkhbTAaOyWg4cAkw7UXokF2uu8",
  authDomain: "pedidos-87064.firebaseapp.com",
  databaseURL: "https://pedidos-87064-default-rtdb.firebaseio.com",
  projectId: "pedidos-87064",
  storageBucket: "pedidos-87064.firebasestorage.app",
  messagingSenderId: "294352872886",
  appId: "1:294352872886:web:a5ffe0a214f23dca73cd17"
};

const GOOGLE_SHEETS_CONFIG = {
    API_KEY: 'AIzaSyDFDc_cr4Zw0yGjAugSdIdpmoWy5UPW4rs',
    SPREADSHEET_ID: '1cD50d0-oSTogEe9tYo9ABUSP1ONCy3SAV92zsYYIG84',
    RANGO: 'Lista!A2:S'
};

// Apps Script que envía el correo de confirmación del pedido. Es el mismo de
// pedidosv2: el código y la guía están en homepoint/pedidosv2/correoContacto.
const CORREO_PEDIDO_URL = 'https://script.google.com/macros/s/AKfycbxI2uwPfN47GxbjSkBYOujSdSmYMWrlyOcwBGOf81NZ40vEAhSp_9vu4lDob63J37FadA/exec';
