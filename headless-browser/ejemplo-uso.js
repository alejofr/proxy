/**
 * Ejemplo de uso de la API del Headless Browser Viewer
 * 
 * Este archivo muestra cómo usar la API para visualizar sitios web
 */

const axios = require('axios');
const fs = require('fs');

const API_URL = 'http://localhost:3000';

// Ejemplo 1: Visualizar un sitio web básico
async function visualizarSitioBasico() {
  try {
    console.log('📡 Visualizando sitio web...');
    
    const response = await axios.post(`${API_URL}/api/view-site`, {
      url: 'https://www.google.com'
    });

    console.log('✅ Sitio cargado correctamente');
    console.log('📄 HTML recibido:', response.data.html.substring(0, 200) + '...');
    
    // Guardar el HTML en un archivo para verlo
    fs.writeFileSync('sitio-visualizado.html', response.data.html);
    console.log('💾 HTML guardado en: sitio-visualizado.html');
    
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

// Ejemplo 2: Visualizar con optimizaciones
async function visualizarConOptimizaciones() {
  try {
    console.log('📡 Visualizando sitio con optimizaciones...');
    
    const response = await axios.post(`${API_URL}/api/view-site`, {
      url: 'https://www.ejemplo.com',
      optimizations: {
        // Remover elementos específicos
        removeElements: [
          '.ad',
          '#cookie-banner',
          '[class*="advertisement"]'
        ],
        // Modificar estilos
        modifyStyles: [
          {
            selector: 'body',
            styles: {
              fontSize: '18px',
              fontFamily: 'Arial, sans-serif'
            }
          }
        ],
        // Inyectar CSS personalizado
        injectCSS: `
          body {
            background-color: #f0f0f0 !important;
          }
          .header {
            display: none !important;
          }
        `,
        // Modificar atributos
        modifyAttributes: [
          {
            selector: 'img',
            attributes: {
              loading: 'lazy',
              decoding: 'async'
            }
          }
        ]
      }
    });

    console.log('✅ Sitio cargado con optimizaciones');
    fs.writeFileSync('sitio-optimizado.html', response.data.html);
    console.log('💾 HTML guardado en: sitio-optimizado.html');
    
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

// Ejemplo 3: Capturar screenshot
async function capturarScreenshot() {
  try {
    console.log('📸 Capturando screenshot...');
    
    const response = await axios.post(
      `${API_URL}/api/screenshot`,
      {
        url: 'https://www.google.com',
        width: 1920,
        height: 1080
      },
      {
        responseType: 'arraybuffer'
      }
    );

    fs.writeFileSync('screenshot.png', response.data);
    console.log('✅ Screenshot guardado en: screenshot.png');
    
  } catch (error) {
    console.error('❌ Error:', error.response?.data || error.message);
  }
}

// Ejecutar ejemplos
async function main() {
  const args = process.argv.slice(2);
  const comando = args[0];

  if (comando === 'basico') {
    const url = args[1] || 'https://www.google.com';
    await visualizarSitioBasico();
  } else if (comando === 'optimizado') {
    const url = args[1] || 'https://www.ejemplo.com';
    await visualizarConOptimizaciones();
  } else if (comando === 'screenshot') {
    const url = args[1] || 'https://www.google.com';
    await capturarScreenshot();
  } else {
    console.log(`
📖 Uso del script de ejemplo:

  node ejemplo-uso.js basico [URL]
    - Visualiza un sitio web básico
    - Ejemplo: node ejemplo-uso.js basico https://www.google.com

  node ejemplo-uso.js optimizado [URL]
    - Visualiza un sitio con optimizaciones aplicadas
    - Ejemplo: node ejemplo-uso.js optimizado https://www.ejemplo.com

  node ejemplo-uso.js screenshot [URL]
    - Captura un screenshot del sitio
    - Ejemplo: node ejemplo-uso.js screenshot https://www.google.com

🌐 O usa la interfaz web:
  1. Inicia el servidor: npm start
  2. Abre: http://localhost:3000
  3. Ingresa la URL en el campo de texto
  4. Haz clic en "Visualizar Sitio"
    `);
  }
}

main();

