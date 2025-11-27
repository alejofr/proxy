const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer');
const axios = require('axios');
const { createProxyMiddleware } = require('http-proxy-middleware');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Almacenar instancias de navegador y páginas
let browserInstance = null;
const pageCache = new Map(); // htmlId -> { page, url }

// Función para obtener o crear instancia del navegador
async function getBrowser() {
  if (!browserInstance) {
    browserInstance = await puppeteer.launch({
      headless: false, // Mostrar el navegador para debugging (cambiar a true en producción)
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu',
        '--window-size=1920,1080',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });
  }
  return browserInstance;
}

// Función para manejar el desafío de Cloudflare
async function handleCloudflareChallenge(page) {
  try {
    console.log('🔍 Verificando si hay desafío de Cloudflare...');
    await page.waitForTimeout(3000);
    
    const hasChallenge = await page.evaluate(() => {
      const cloudflareIframes = document.querySelectorAll(
        'iframe[src*="challenges.cloudflare.com"], ' +
        'iframe[src*="turnstile"], ' +
        'iframe[id*="cf-"]'
      );
      if (cloudflareIframes.length > 0) return true;
      
      const challengeText = document.body.innerText.toLowerCase();
      if (challengeText.includes('checking your browser') || 
          challengeText.includes('just a moment')) {
        return true;
      }
      return false;
    });
    
    if (!hasChallenge) {
      console.log('✅ No se detectó desafío de Cloudflare');
      return false;
    }
    
    console.log('🛡️ Desafío de Cloudflare detectado, intentando resolver...');
    
    const iframeSelectors = [
      'iframe[src*="challenges.cloudflare.com/turnstile"]',
      'iframe[src*="turnstile"]',
      'iframe[id*="cf-"]'
    ];
    
    for (const iframeSelector of iframeSelectors) {
      try {
        const iframe = await page.$(iframeSelector);
        if (iframe) {
          console.log(`📍 Encontrado iframe de Cloudflare: ${iframeSelector}`);
          
          try {
            await iframe.click({ delay: 100 });
            console.log('✅ Clic realizado en iframe');
            await page.waitForTimeout(5000);
            
            // Verificar si se resolvió
            const isResolved = await page.evaluate(() => {
              const challengeElements = document.querySelectorAll(
                '#cf-challenge-running, iframe[src*="challenges.cloudflare.com"]'
              );
              return challengeElements.length === 0;
            });
            
            if (isResolved) {
              console.log('✅ Desafío de Cloudflare resuelto');
              return true;
            }
          } catch (e) {
            const frame = await iframe.contentFrame();
            if (frame) {
              const checkbox = await frame.$('input[type="checkbox"], .mark, [role="checkbox"]');
              if (checkbox) {
                await checkbox.click();
                await page.waitForTimeout(5000);
                return true;
              }
            }
          }
        }
      } catch (e) {
        continue;
      }
    }
    
    return false;
  } catch (error) {
    console.warn('⚠️ Error al manejar desafío de Cloudflare:', error.message);
    return false;
  }
}

// Script para inyectar proxy transparente en todas las peticiones
function getProxyInjectionScript(baseUrl) {
  return `
    (function() {
      const PROXY_BASE = '${baseUrl}/api/proxy';
      const CURRENT_ORIGIN = window.location.origin;
      
      // Función para determinar si una URL debe pasar por el proxy
      function shouldProxy(url) {
        if (!url || typeof url !== 'string') return false;
        
        // No interceptar URLs especiales
        if (url.startsWith('data:') || url.startsWith('blob:') || 
            url.startsWith('about:') || url.startsWith('javascript:') ||
            url.startsWith('mailto:') || url.startsWith('tel:') || 
            url.startsWith('#')) {
          return false;
        }
        
        // Convertir a URL completa si es relativa
        let fullUrl;
        try {
          if (url.startsWith('http://') || url.startsWith('https://')) {
            fullUrl = url;
          } else if (url.startsWith('/')) {
            fullUrl = CURRENT_ORIGIN + url;
          } else {
            fullUrl = new URL(url, window.location.href).href;
          }
        } catch (e) {
          // Si no se puede parsear, no interceptar
          return false;
        }
        
        // No interceptar si es del mismo origen (rutas internas de la SPA)
        try {
          const urlObj = new URL(fullUrl);
          if (urlObj.origin === CURRENT_ORIGIN) {
            // Verificar si es una ruta de API o recurso externo
            // Si es una ruta que parece ser de routing interno (como "routes/$"), no interceptar
            const pathname = urlObj.pathname;
            
            // Rutas que NO deben interceptarse (routing interno de SPAs)
            const internalRoutes = [
              /^\\/routes\\//,           // Rutas de React Router
              /^\\/\\$/,                // Rutas con $
              /^\\/[^\\/]+\\$/,         // Rutas como /chat$
              /^\\/api\\/proxy/,        // Ya es una petición al proxy
              /^\\/view\\//,            // Rutas de visualización
              /^\\/api\\/load-site/     // Endpoint de carga
            ];
            
            // Si coincide con una ruta interna, no interceptar
            for (const pattern of internalRoutes) {
              if (pattern.test(pathname)) {
                return false;
              }
            }
            
            // FORZAR interceptación para recursos del CDN de OpenAI
            if (fullUrl.includes('cdn.oaistatic.com') || fullUrl.includes('oaistatic.com')) {
              return true;
            }
            
            // Si es una ruta que parece ser un recurso estático o API del mismo dominio, interceptar
            // Pero si es solo una ruta de navegación, no interceptar
            if (pathname.match(/\\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)$/i)) {
              return true; // Recursos estáticos sí interceptar
            }
            
            // Si tiene query params o parece ser una API, interceptar
            if (urlObj.search || pathname.includes('/api/') || pathname.includes('/v1/')) {
              return true;
            }
            
            // Por defecto, no interceptar rutas del mismo origen (son routing interno)
            return false;
          }
          
          // Si es de otro origen, siempre interceptar
          return true;
        } catch (e) {
          return false;
        }
      }
      
      // Interceptar fetch
      const originalFetch = window.fetch;
      window.fetch = function(url, options = {}) {
        // Si es un objeto Request, obtener la URL
        if (url instanceof Request) {
          url = url.url;
        }
        
        // Verificar si debe pasar por el proxy
        if (!shouldProxy(url)) {
          return originalFetch.call(this, url, options);
        }
        
        // Convertir a URL completa
        let fullUrl = url;
        try {
          if (typeof url === 'string' && !url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
            fullUrl = new URL(url, window.location.href).href;
          } else if (typeof url === 'string' && url.startsWith('/')) {
            fullUrl = CURRENT_ORIGIN + url;
          }
        } catch (e) {
          return originalFetch.call(this, url, options);
        }
        
        // Redirigir al proxy
        const proxyUrl = PROXY_BASE + '?url=' + encodeURIComponent(fullUrl);
        
        console.log('[Proxy] Interceptando fetch:', fullUrl);
        
        // Mantener los headers originales
        const proxyOptions = {
          ...options,
          headers: {
            ...options.headers,
            'X-Original-URL': fullUrl
          }
        };
        
        return originalFetch.call(this, proxyUrl, proxyOptions);
      };
      
      // Interceptar XMLHttpRequest
      const originalXHROpen = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function(method, url, async, user, password) {
        // Verificar si debe pasar por el proxy
        if (!shouldProxy(url)) {
          return originalXHROpen.call(this, method, url, async, user, password);
        }
        
        // Convertir a URL completa
        let fullUrl = url;
        try {
          if (typeof url === 'string' && !url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
            fullUrl = new URL(url, window.location.href).href;
          } else if (typeof url === 'string' && url.startsWith('/')) {
            fullUrl = CURRENT_ORIGIN + url;
          }
        } catch (e) {
          return originalXHROpen.call(this, method, url, async, user, password);
        }
        
        // Redirigir al proxy
        const proxyUrl = PROXY_BASE + '?url=' + encodeURIComponent(fullUrl);
        
        console.log('[Proxy] Interceptando XHR:', fullUrl);
        
        // Guardar la URL original
        this._originalUrl = fullUrl;
        
        return originalXHROpen.call(this, method, proxyUrl, async, user, password);
      };
      
      // Interceptar setRequestHeader para añadir la URL original
      const originalSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
      XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
        if (this._originalUrl && header.toLowerCase() !== 'x-original-url') {
          // Añadir header con la URL original si no existe
          try {
            originalSetRequestHeader.call(this, 'X-Original-URL', this._originalUrl);
          } catch (e) {
            // Ignorar si ya existe
          }
        }
        return originalSetRequestHeader.call(this, header, value);
      };
      
      // Interceptar WebSocket (no interceptar por ahora)
      const originalWebSocket = window.WebSocket;
      window.WebSocket = function(url, protocols) {
        // No interceptar WebSockets
        return new originalWebSocket(url, protocols);
      };
      
      // Script para manejar errores de carga de recursos y reintentarlos con proxy
      (function() {
        // Interceptar errores de carga de scripts
        window.addEventListener('error', function(event) {
          const target = event.target;
          
          // Si es un error de carga de script, link o img
          if (target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK' || target.tagName === 'IMG')) {
            const src = target.src || target.href;
            
            if (src && !src.includes('/api/proxy') && 
                (src.includes('cdn.oaistatic.com') || src.includes('oaistatic.com') || 
                 src.startsWith('http://') || src.startsWith('https://'))) {
              
              console.log('[Proxy] Error de carga detectado, reintentando con proxy:', src);
              
              // Reintentar con proxy
              const proxyUrl = PROXY_BASE + '?url=' + encodeURIComponent(src);
              
              if (target.tagName === 'SCRIPT') {
                const newScript = document.createElement('script');
                newScript.src = proxyUrl;
                newScript.onerror = function() {
                  console.error('[Proxy] Error al cargar script incluso con proxy:', src);
                };
                document.head.appendChild(newScript);
              } else if (target.tagName === 'LINK') {
                const newLink = document.createElement('link');
                newLink.rel = target.rel || 'stylesheet';
                newLink.href = proxyUrl;
                newLink.onerror = function() {
                  console.error('[Proxy] Error al cargar CSS incluso con proxy:', src);
                };
                document.head.appendChild(newLink);
              } else if (target.tagName === 'IMG') {
                target.src = proxyUrl;
              }
              
              // Prevenir que el error se propague
              event.preventDefault();
              return false;
            }
          }
        }, true); // Usar capture phase
        
        // Interceptar errores no capturados de scripts
        const originalOnError = window.onerror;
        window.onerror = function(msg, url, lineNo, colNo, error) {
          // Si el error es de un recurso del CDN, intentar cargarlo con proxy
          if (url && (url.includes('cdn.oaistatic.com') || url.includes('oaistatic.com'))) {
            console.log('[Proxy] Error de script detectado, reintentando con proxy:', url);
            const proxyUrl = PROXY_BASE + '?url=' + encodeURIComponent(url);
            
            const script = document.createElement('script');
            script.src = proxyUrl;
            script.onload = function() {
              console.log('[Proxy] Script recargado exitosamente con proxy');
            };
            script.onerror = function() {
              console.error('[Proxy] Error al recargar script con proxy');
            };
            document.head.appendChild(script);
            
            return true; // Prevenir que el error se propague
          }
          
          // Para otros errores, usar el handler original
          if (originalOnError) {
            return originalOnError.apply(this, arguments);
          }
          return false;
        };
      })();
      
      console.log('✅ Proxy transparente inyectado correctamente');
    })();
  `;
}

app.get('/puppter', async(req, res) => {
    const launch = await puppeteer.launch({
        // headless: false,
        // args: [
        //     '--no-sandbox',
        //     '--disable-setuid-sandbox',
        //     '--disable-dev-shm-usage',
        //     '--disable-accelerated-2d-canvas',
        //     '--disable-gpu',
        //     '--window-size=1920,1080'
        // ]
    });
    const page = await launch.newPage();
    await page.goto('https://chatgpt.com');
    const html = await page.content();
    res.send(html);
});

// Endpoint para cargar un sitio con proxy inyectado
app.post('/api/load-site', async (req, res) => {
  const { url } = req.body;

  if (!url) {
    return res.status(400).json({ error: 'URL es requerida' });
  }

  let page = null;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();

    // Configurar viewport
    await page.setViewport({
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1
    });

    // Inyectar el proxy ANTES de navegar
    const proxyScript = getProxyInjectionScript(`https://putos.loca.lt`);
    await page.evaluateOnNewDocument(proxyScript);

    // Navegar a la URL
    console.log(`🌐 Navegando a: ${url}`);
    await page.goto(url, {
      waitUntil: 'networkidle2',
      timeout: 60000
    });

    // Manejar desafío de Cloudflare si existe
    await handleCloudflareChallenge(page);

    // Esperar un poco más
    await page.waitForTimeout(2000);

    // Obtener el HTML actualizado
    const html = await page.content();
    
    // Generar ID único
    const htmlId = Date.now().toString(36) + Math.random().toString(36).substr(2);
    
    // Guardar la página en caché (no cerrarla)
    pageCache.set(htmlId, { page, url });
    
    // Procesar HTML para inyectar el proxy también en recursos estáticos
    const processedHtml = processHtmlForProxy(html, url, htmlId);

    res.json({
      success: true,
      htmlId: htmlId,
      url: url,
      message: 'Sitio cargado con proxy transparente inyectado'
    });

  } catch (error) {
    console.error('Error al cargar el sitio:', error);
    if (page) {
      await page.close().catch(() => {});
    }
    res.status(500).json({
      error: 'Error al cargar el sitio web',
      message: error.message
    });
  }
});

// Función para procesar HTML y reemplazar URLs de recursos con proxy
function processHtmlForProxy(html, baseUrl, htmlId) {
  const baseUrlObj = new URL(baseUrl);
  const proxyBase = `https://putos.loca.lt/api/proxy`;
  
  // Reemplazar URLs en src, href, etc. para recursos estáticos
  // ESPECIALMENTE recursos del CDN de OpenAI
  html = html.replace(/(src|href|action)=["']([^"']+)["']/gi, (match, attr, url) => {
    // Ignorar URLs especiales
    if (url.startsWith('data:') || url.startsWith('javascript:') || 
        url.startsWith('mailto:') || url.startsWith('tel:') || url.startsWith('#')) {
      return match;
    }
    
    try {
      let fullUrl;
      if (url.startsWith('http://') || url.startsWith('https://')) {
        fullUrl = url;
      } else if (url.startsWith('//')) {
        fullUrl = baseUrlObj.protocol + url;
      } else if (url.startsWith('/')) {
        fullUrl = baseUrlObj.origin + url;
      } else {
        fullUrl = new URL(url, baseUrl).href;
      }
      
      // FORZAR proxy para recursos del CDN de OpenAI
      if (fullUrl.includes('cdn.oaistatic.com') || fullUrl.includes('oaistatic.com')) {
        return `${attr}="${proxyBase}?url=${encodeURIComponent(fullUrl)}"`;
      }
      
      // Para otros recursos, también usar proxy si son externos
      if (fullUrl.startsWith('http://') || fullUrl.startsWith('https://')) {
        return `${attr}="${proxyBase}?url=${encodeURIComponent(fullUrl)}"`;
      }
      
      return match;
    } catch (e) {
      return match;
    }
  });
  
  return html;
}

// Endpoint proxy para todas las peticiones
app.get('/api/proxy', async (req, res) => {
  const { url } = req.query;
  const originalUrl = req.headers['x-original-url'] || url;

  if (!url && !originalUrl) {
    return res.status(400).json({ error: 'URL es requerida' });
  }

  const targetUrl = originalUrl || url;

  try {
    console.log(`🔄 Proxy: ${req.method} ${targetUrl}`);
    
    // Obtener el método HTTP
    const method = req.method || 'GET';
    
    // Preparar headers
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': req.headers.accept || '*/*',
      'Accept-Language': req.headers['accept-language'] || 'en-US,en;q=0.9',
      'Referer': req.headers.referer || targetUrl
    };
    
    // Copiar headers relevantes del request original
    if (req.headers['content-type']) {
      headers['Content-Type'] = req.headers['content-type'];
    }
    if (req.headers.authorization) {
      headers['Authorization'] = req.headers.authorization;
    }
    
    // Realizar la petición
    const config = {
      method: method,
      url: targetUrl,
      headers: headers,
      timeout: 30000,
      maxRedirects: 5,
      validateStatus: (status) => status < 500,
      responseType: 'arraybuffer'
    };
    
    // Si hay body (POST, PUT, etc.), incluirlo
    if (req.body && Object.keys(req.body).length > 0) {
      config.data = req.body;
    }
    
    const response = await axios(config);

    // Determinar content-type
    let contentType = response.headers['content-type'] || 'application/octet-stream';
    
    // Asegurar tipos correctos
    if (targetUrl.includes('.js') || targetUrl.includes('api.js')) {
      contentType = 'application/javascript; charset=utf-8';
    } else if (targetUrl.includes('.css')) {
      contentType = 'text/css; charset=utf-8';
    }
    
    // Configurar headers de respuesta
    res.set({
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Original-URL',
      'Access-Control-Expose-Headers': 'Content-Type',
      'Cache-Control': 'public, max-age=3600'
    });

    res.status(response.status).send(response.data);
    
  } catch (error) {
    console.error('Error en proxy:', error.message);
    res.status(error.response?.status || 500).json({ 
      error: 'Error en proxy',
      message: error.message 
    });
  }
});

// Endpoint POST para proxy (peticiones POST, PUT, etc.)
app.post('/api/proxy', async (req, res) => {
  const { url } = req.query;
  const originalUrl = req.headers['x-original-url'] || url;

  if (!url && !originalUrl) {
    return res.status(400).json({ error: 'URL es requerida' });
  }

  const targetUrl = originalUrl || url;

  try {
    console.log(`🔄 Proxy POST: ${targetUrl}`);
    
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': req.headers.accept || '*/*',
      'Content-Type': req.headers['content-type'] || 'application/json'
    };
    
    if (req.headers.authorization) {
      headers['Authorization'] = req.headers.authorization;
    }
    
    const response = await axios({
      method: 'POST',
      url: targetUrl,
      headers: headers,
      data: req.body,
      timeout: 30000,
      maxRedirects: 5,
      validateStatus: (status) => status < 500,
      responseType: 'arraybuffer'
    });

    let contentType = response.headers['content-type'] || 'application/json';
    
    res.set({
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Original-URL'
    });

    res.status(response.status).send(response.data);
    
  } catch (error) {
    console.error('Error en proxy POST:', error.message);
    res.status(error.response?.status || 500).json({ 
      error: 'Error en proxy',
      message: error.message 
    });
  }
});

// Endpoint para servir la página procesada
app.get('/view/:htmlId', async (req, res) => {
  const { htmlId } = req.params;
  const cached = pageCache.get(htmlId);

  if (!cached) {
    return res.status(404).send(`
      <!DOCTYPE html>
      <html>
      <head><title>Error</title></head>
      <body>
        <h1>Página no encontrada o expirada</h1>
        <p>La sesión ha expirado. Por favor, vuelve a cargar el sitio.</p>
        <a href="/">Volver al inicio</a>
      </body>
      </html>
    `);
  }

  try {
    // Obtener el HTML actualizado de la página
    const html = await cached.page.content();
    
    // Procesar el HTML para forzar que TODOS los recursos del CDN pasen por el proxy
    let processedHtml = processHtmlForProxy(html, cached.url, htmlId);
    
    // Inyectar el script del proxy en el HTML (al inicio del head para que se ejecute primero)
    const proxyScript = getProxyInjectionScript(`https://putos.loca.lt`);
    const scriptTag = `<script>${proxyScript}</script>`;
    
    let finalHtml = processedHtml;
    
    // Insertar el script lo más temprano posible (antes de cualquier otro script)
    if (finalHtml.includes('<head>')) {
      finalHtml = finalHtml.replace('<head>', '<head>' + scriptTag);
    } else if (finalHtml.includes('</head>')) {
      finalHtml = finalHtml.replace('</head>', scriptTag + '</head>');
    } else if (finalHtml.includes('<body')) {
      finalHtml = finalHtml.replace('<body', scriptTag + '<body');
    } else {
      finalHtml = scriptTag + finalHtml;
    }

    res.set({
      'Content-Type': 'text/html; charset=utf-8',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors 'self' *;"
    });

    res.send(finalHtml);
    
  } catch (error) {
    console.error('Error al servir página:', error);
    res.status(500).send('Error al cargar la página');
  }
});

// Manejar todas las rutas bajo /view/:htmlId/* para routing de SPAs
app.get('/view/:htmlId/*', async (req, res) => {
  // Redirigir a la ruta base /view/:htmlId
  // Las SPAs manejarán el routing en el cliente
  const { htmlId } = req.params;
  res.redirect(`/view/${htmlId}`);
});

// Endpoint de salud
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    message: 'Servidor funcionando correctamente',
    activePages: pageCache.size
  });
});

// Limpiar páginas expiradas cada 10 minutos
setInterval(() => {
  console.log(`🧹 Limpiando caché. Páginas activas: ${pageCache.size}`);
  // En producción, podrías implementar lógica para cerrar páginas inactivas
}, 10 * 60 * 1000);

// Cerrar navegador al cerrar la aplicación
process.on('SIGINT', async () => {
  console.log('\n🛑 Cerrando navegador y limpiando recursos...');
  
  // Cerrar todas las páginas
  for (const [htmlId, cached] of pageCache.entries()) {
    try {
      await cached.page.close();
    } catch (e) {
      console.error(`Error cerrando página ${htmlId}:`, e);
    }
  }
  pageCache.clear();
  
  if (browserInstance) {
    await browserInstance.close();
  }
  process.exit(0);
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor headless proxy corriendo en http://localhost:${PORT}`);
  console.log(`📡 Endpoints disponibles:`);
  console.log(`   POST /api/load-site - Cargar sitio con proxy`);
  console.log(`   GET  /view/:htmlId - Ver página procesada`);
  console.log(`   GET  /api/proxy - Proxy de peticiones`);
  console.log(`   GET  /health - Estado del servidor`);
  console.log(`\n💡 El proxy intercepta automáticamente todas las peticiones del sitio cargado`);
});

