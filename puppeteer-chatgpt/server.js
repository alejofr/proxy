const express = require('express');
const puppeteer = require('puppeteer-extra')

// add stealth plugin and use defaults (all evasion techniques)
const StealthPlugin = require('puppeteer-extra-plugin-stealth')
puppeteer.use(StealthPlugin())
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3002;

// Función para encontrar Chrome instalado en Windows
function findChromePath() {
  const possiblePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe',
    process.env.PROGRAMFILES + '\\Google\\Chrome\\Application\\chrome.exe',
    process.env['PROGRAMFILES(X86)'] + '\\Google\\Chrome\\Application\\chrome.exe',
  ];

  for (const chromePath of possiblePaths) {
    if (fs.existsSync(chromePath)) {
      console.log(`✅ Chrome encontrado en: ${chromePath}`);
      return chromePath;
    }
  }

  console.log('⚠️ Chrome no encontrado en las rutas comunes, usando Chrome de Puppeteer');
  return null;
}

// Middleware
app.use(express.json());
app.use(express.static('public'));

// Variable para almacenar la instancia del navegador
let browserInstance = null;
let pageInstance = null;

// Función para obtener o crear instancia del navegador
async function getBrowser() {
  if (!browserInstance) {
    // Buscar Chrome instalado en el sistema
    const chromePath = findChromePath();
    
    const launchOptions = {
      headless: false, // Mostrar el navegador (IMPORTANTE: false para WebSockets)
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--window-size=1920,1080',
        '--start-maximized',
        // Ocultar automatización
        '--disable-blink-features=AutomationControlled',
        // Permitir WebSockets y conexiones en tiempo real
        '--disable-features=IsolateOrigins,site-per-process',
        '--enable-features=NetworkService,NetworkServiceInProcess',
        // Permitir conexiones WebSocket
        '--enable-websocket-over-http',
        '--allow-running-insecure-content',
        // Deshabilitar restricciones que puedan bloquear WebSockets
        '--disable-web-security',
        '--disable-site-isolation-trials',
        // Mejorar rendimiento de red
        '--enable-network-service-logging',
        '--disable-background-networking',
        // Permitir todas las conexiones
        '--disable-background-timer-throttling',
        '--disable-renderer-backgrounding',
        '--disable-backgrounding-occluded-windows',
        // GPU y aceleración (puede ayudar con WebSockets)
        '--enable-gpu',
        '--enable-accelerated-2d-canvas',
        // Permisos adicionales
        '--enable-permissions-api',
        '--enable-features=WebRTC'
      ],
      // Configuración adicional para WebSockets
      ignoreDefaultArgs: ['--enable-automation'], // Remover flag de automation
      defaultViewport: null, // Usar viewport del navegador
      ignoreHTTPSErrors: false, // No ignorar errores HTTPS (importante para WebSockets seguros)
    };
    
    // Si se encuentra Chrome instalado, usarlo
    if (chromePath) {
      launchOptions.executablePath = chromePath;
      console.log('🚀 Usando Chrome instalado en tu PC');
    } else {
      console.log('⚠️ Usando Chrome de Puppeteer (no se encontró Chrome instalado)');
    }
    
    browserInstance = await puppeteer.launch(launchOptions);
  }
  return browserInstance;
}

// Función para obtener o crear la página
async function getPage() {
  const browser = await getBrowser();
  if (!pageInstance) {
    pageInstance = await browser.newPage();
   
    
    // Habilitar WebSockets en la página - Bypass CSP para permitir conexiones
    await pageInstance.setBypassCSP(true);
    
    // Configurar viewport
    await pageInstance.setViewport({
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1
    });
    
    // Configurar User-Agent realista
    await pageInstance.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
    );
    
    // Ocultar que es Puppeteer/automation y habilitar WebSockets
    await pageInstance.evaluateOnNewDocument(() => {
      // Eliminar webdriver property
      Object.defineProperty(navigator, 'webdriver', {
        get: () => false,
      });
      
      // Modificar permissions
      const originalQuery = window.navigator.permissions.query;
      window.navigator.permissions.query = (parameters) => (
        parameters.name === 'notifications' ?
          Promise.resolve({ state: Notification.permission }) :
          originalQuery(parameters)
      );
      
      // Modificar plugins
      Object.defineProperty(navigator, 'plugins', {
        get: () => [1, 2, 3, 4, 5],
      });
      
      // Modificar languages
      Object.defineProperty(navigator, 'languages', {
        get: () => ['en-US', 'en'],
      });
      
      // Modificar chrome
      window.chrome = {
        runtime: {},
      };
      
      // Asegurar que WebSocket esté disponible
      if (!window.WebSocket) {
        console.warn('WebSocket no está disponible');
      } else {
        console.log('✅ WebSocket disponible');
      }
      
      // Permitir conexiones WebSocket sin restricciones
      // No interceptar WebSocket (dejarlo funcionar normalmente)
    });
    
    // Configurar permisos para WebSockets usando CDP (Chrome DevTools Protocol)
    try {
      const client = await pageInstance.target().createCDPSession();
      
      // Habilitar Network domain para WebSockets
      await client.send('Network.enable');
      
      // Habilitar Runtime domain
      await client.send('Runtime.enable');
      
      // Escuchar eventos de WebSocket para debugging
      client.on('Network.webSocketCreated', ({ requestId, url }) => {
        console.log(`🔌 WebSocket creado: ${url}`);
      });
      
      client.on('Network.webSocketClosed', ({ requestId, wasClean }) => {
        console.log(`🔌 WebSocket cerrado (wasClean: ${wasClean})`);
      });
      
      client.on('Network.webSocketFrameReceived', ({ requestId, response }) => {
        // Solo log si es necesario (puede ser muy verboso)
        // console.log(`📥 WebSocket frame recibido`);
      });
      
      client.on('Network.webSocketFrameSent', ({ requestId, response }) => {
        // Solo log si es necesario
        // console.log(`📤 WebSocket frame enviado`);
      });
      
      console.log('✅ Configuración de WebSockets habilitada via CDP');
    } catch (e) {
      console.warn('⚠️ No se pudo configurar CDP, pero WebSockets deberían funcionar:', e.message);
    }
    
    // Configurar headers adicionales (importante para WebSockets)
    await pageInstance.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate, br',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Connection': 'keep-alive', // Importante para WebSockets
      'Upgrade-Insecure-Requests': '1',
      'Sec-WebSocket-Extensions': 'permessage-deflate; client_max_window_bits',
    });
    
    // Configurar permisos de geolocalización y otros (pueden ser requeridos)
    try {
      const context = browser.defaultBrowserContext();
      await context.overridePermissions('https://chat.openai.com', [
        'geolocation',
        'notifications',
        'camera',
        'microphone'
      ]);
      console.log('✅ Permisos configurados para chat.openai.com');
    } catch (e) {
      console.warn('⚠️ No se pudieron configurar permisos:', e.message);
    }
  }
  return pageInstance;
}

// Endpoint para abrir ChatGPT
app.get('/open', async (req, res) => {
  try {
    console.log('🚀 Abriendo ChatGPT...');
    
    const page = await getPage();
    
    // Navegar a ChatGPT
    await page.goto('https://chat.openai.com', {
      waitUntil: 'networkidle2',
      timeout: 60000
    });

    await page.waitForSelector('iframe[src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/f/ov2/av0/rch/3c2z4/0x4AAAAAAADnPIDROrmt1Wwj/light/fbE/new/normal?lang=auto"]');
    
    // Esperar a que la página cargue completamente
    await page.waitForTimeout(3000);
    
    // Paso 4: Intentar resolver Cloudflare si existe (COMENTADO)
    // try {
    //   const cloudflareIframe = await page.$('iframe[src*="challenges.cloudflare.com"]');
    //   if (cloudflareIframe) {
    //     console.log('🛡️ Desafío de Cloudflare detectado, intentando resolver...');
    //     await cloudflareIframe.click();
    //     await page.waitForTimeout(5000);
    //   }
    // } catch (e) {
    //   console.log('⚠️ No se pudo resolver Cloudflare automáticamente');
    // }
    
    // Esperar un poco más para que se carguen los recursos
    await page.waitForTimeout(2000);
    
    console.log('✅ ChatGPT cargado');
    console.log('⚠️ Nota: Los errores 403 son normales si no estás autenticado');
    console.log('💡 Necesitas iniciar sesión manualmente en el navegador');
    
    res.json({
      success: true,
      message: 'ChatGPT abierto en el navegador de Puppeteer. Inicia sesión manualmente para evitar errores 403.',
      url: 'https://chat.openai.com',
      note: 'Los errores 403 son normales sin autenticación. Inicia sesión en el navegador para usar ChatGPT.'
    });
    
  } catch (error) {
    console.error('❌ Error al abrir ChatGPT:', error);
    res.status(500).json({
      error: 'Error al abrir ChatGPT',
      message: error.message
    });
  }
});

// Endpoint para obtener el HTML de ChatGPT
app.get('/html', async (req, res) => {
  try {
    const page = await getPage();
    
    // Verificar si la página está cargada
    const currentUrl = page.url();
    if (!currentUrl.includes('chat.openai.com') && !currentUrl.includes('chatgpt.com')) {
      // Si no está en ChatGPT, navegar allí
      await page.goto('https://chat.openai.com', {
        waitUntil: 'networkidle2',
        timeout: 60000
      });
    }
    
    // Esperar un poco para que cargue completamente
    await page.waitForTimeout(3000);
    
    // Obtener el HTML
    const html = await page.content();
    
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
    
  } catch (error) {
    console.error('❌ Error al obtener HTML:', error);
    res.status(500).json({
      error: 'Error al obtener HTML',
      message: error.message
    });
  }
});

// Endpoint para obtener screenshot
app.get('/screenshot', async (req, res) => {
  try {
    const page = await getPage();
    
    // Verificar si la página está cargada
    const currentUrl = page.url();
    if (!currentUrl.includes('chat.openai.com') && !currentUrl.includes('chatgpt.com')) {
      await page.goto('https://chat.openai.com', {
        waitUntil: 'networkidle2',
        timeout: 60000
      });
    }
    
    await page.waitForTimeout(2000);
    
    // Tomar screenshot
    const screenshot = await page.screenshot({
      type: 'png',
      fullPage: true
    });
    
    res.set('Content-Type', 'image/png');
    res.send(screenshot);
    
  } catch (error) {
    console.error('❌ Error al tomar screenshot:', error);
    res.status(500).json({
      error: 'Error al tomar screenshot',
      message: error.message
    });
  }
});

// Endpoint para cerrar el navegador
app.get('/close', async (req, res) => {
  try {
    if (pageInstance) {
      await pageInstance.close();
      pageInstance = null;
    }
    
    if (browserInstance) {
      await browserInstance.close();
      browserInstance = null;
    }
    
    res.json({
      success: true,
      message: 'Navegador cerrado'
    });
    
  } catch (error) {
    console.error('❌ Error al cerrar navegador:', error);
    res.status(500).json({
      error: 'Error al cerrar navegador',
      message: error.message
    });
  }
});

// Endpoint de salud
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'Servidor funcionando',
    browserOpen: browserInstance !== null,
    pageOpen: pageInstance !== null
  });
});

// Cerrar navegador al cerrar la aplicación
process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando navegador...');
  
  if (pageInstance) {
    await pageInstance.close().catch(() => {});
  }
  
  if (browserInstance) {
    await browserInstance.close().catch(() => {});
  }
  
  process.exit(0);
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor Puppeteer ChatGPT corriendo en http://localhost:${PORT}`);
  console.log(`📡 Endpoints disponibles:`);
  console.log(`   GET /open - Abrir ChatGPT en el navegador`);
  console.log(`   GET /html - Obtener HTML de ChatGPT`);
  console.log(`   GET /screenshot - Tomar screenshot`);
  console.log(`   GET /close - Cerrar navegador`);
  console.log(`   GET /health - Estado del servidor`);
  console.log(`\n💡 Visita http://localhost:${PORT} para usar la interfaz web`);
});

