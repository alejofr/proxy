const express = require('express');
const cors = require('cors');
const puppeteer = require('puppeteer');
const axios = require('axios');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Almacenar instancias de navegador para reutilización
let browserInstance = null;

// Almacenar HTML procesado temporalmente (en producción usar Redis o similar)
const htmlCache = new Map();

// Función para obtener o crear instancia del navegador
async function getBrowser() {
  if (!browserInstance) {
    browserInstance = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--disable-gpu',
        '--window-size=1920,1080'
      ]
    });
  }
  return browserInstance;
}

// Función para manejar el desafío de Cloudflare Turnstile
async function handleCloudflareChallenge(page) {
  try {
    console.log('🔍 Verificando si hay desafío de Cloudflare...');
    
    // Esperar un poco para que la página cargue completamente
    await page.waitForTimeout(3000);
    
    // Verificar si hay un desafío de Cloudflare
    const hasChallenge = await page.evaluate(() => {
      // Buscar iframes de Cloudflare
      const cloudflareIframes = document.querySelectorAll(
        'iframe[src*="challenges.cloudflare.com"], ' +
        'iframe[src*="turnstile"], ' +
        'iframe[id*="cf-"], ' +
        'iframe[data-sitekey], ' +
        'iframe[title*="Cloudflare"]'
      );
      if (cloudflareIframes.length > 0) return true;
      
      // Buscar elementos de Turnstile
      const turnstileElements = document.querySelectorAll(
        '[data-sitekey], ' +
        '[id*="turnstile"], ' +
        '[id*="cf-"], ' +
        '.cf-turnstile, ' +
        '#cf-challenge-running, ' +
        '.cf-browser-verification'
      );
      if (turnstileElements.length > 0) return true;
      
      // Buscar texto indicativo de desafío
      const challengeText = document.body.innerText.toLowerCase();
      if (challengeText.includes('checking your browser') || 
          challengeText.includes('verifying you are human') ||
          challengeText.includes('just a moment') ||
          challengeText.includes('please wait')) {
        return true;
      }
      
      return false;
    });
    
    if (!hasChallenge) {
      console.log('✅ No se detectó desafío de Cloudflare');
      return false;
    }
    
    console.log('🛡️ Desafío de Cloudflare detectado, intentando resolver...');
    
    // Método 1: Buscar y hacer clic en el iframe de Turnstile
    const iframeSelectors = [
      'iframe[src*="challenges.cloudflare.com/turnstile"]',
      'iframe[src*="turnstile"]',
      'iframe[id*="cf-"]',
      'iframe[data-sitekey]',
      '.cf-turnstile iframe',
      '[data-sitekey] iframe'
    ];
    
    let resolved = false;
    
    for (const iframeSelector of iframeSelectors) {
      try {
        const iframe = await page.$(iframeSelector);
        if (iframe) {
          console.log(`📍 Encontrado iframe de Cloudflare: ${iframeSelector}`);
          
          // Intentar hacer clic directamente en el iframe
          try {
            await iframe.click({ delay: 100 });
            console.log('✅ Clic realizado en iframe');
            await page.waitForTimeout(2000);
            resolved = true;
          } catch (e) {
            // Si el clic directo falla, intentar acceder al frame interno
            try {
              const frame = await iframe.contentFrame();
              if (frame) {
                // Buscar el checkbox dentro del iframe
                const checkboxSelectors = [
                  'input[type="checkbox"]',
                  '.mark',
                  '[role="checkbox"]',
                  'label',
                  '.cb-lb',
                  'span[class*="mark"]'
                ];
                
                for (const checkboxSelector of checkboxSelectors) {
                  try {
                    await frame.waitForSelector(checkboxSelector, { timeout: 3000, visible: true });
                    const checkbox = await frame.$(checkboxSelector);
                    if (checkbox) {
                      console.log(`✅ Encontrado checkbox: ${checkboxSelector}`);
                      
                      // Hacer clic en el checkbox
                      await checkbox.click({ delay: 100 });
                      console.log('✅ Clic realizado en checkbox');
                      resolved = true;
                      break;
                    }
                  } catch (e) {
                    continue;
                  }
                }
              }
            } catch (e) {
              console.log('⚠️ No se pudo acceder al frame interno');
            }
          }
          
          if (resolved) break;
        }
      } catch (e) {
        continue;
      }
    }
    
    // Método 2: Si no se encontró el iframe, buscar elementos clickeables
    if (!resolved) {
      console.log('🔍 Intentando método alternativo...');
      
      const clickableSelectors = [
        '[data-sitekey]',
        '.cf-turnstile',
        '#cf-challenge-running',
        '[id*="turnstile"]',
        '.cf-browser-verification'
      ];
      
      for (const selector of clickableSelectors) {
        try {
          await page.waitForSelector(selector, { timeout: 3000, visible: true });
          const element = await page.$(selector);
          if (element) {
            console.log(`📍 Haciendo clic en: ${selector}`);
            
            // Obtener el bounding box del elemento
            const box = await element.boundingBox();
            if (box) {
              // Hacer clic en el centro del elemento
              await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
              console.log('✅ Clic realizado');
              resolved = true;
              break;
            }
          }
        } catch (e) {
          continue;
        }
      }
    }
    
    // Esperar a que se complete la verificación
    if (resolved) {
      console.log('⏳ Esperando a que se complete la verificación de Cloudflare...');
      
      // Esperar hasta 15 segundos para que se complete
      for (let i = 0; i < 15; i++) {
        await page.waitForTimeout(1000);
        
        // Verificar si el desafío se resolvió
        const isResolved = await page.evaluate(() => {
          // Verificar si los elementos de desafío desaparecieron
          const challengeElements = document.querySelectorAll(
            '#cf-challenge-running, ' +
            '.cf-browser-verification, ' +
            'iframe[src*="challenges.cloudflare.com"]'
          );
          
          // Verificar si la URL cambió (sin parámetros de desafío)
          const url = window.location.href;
          const hasChallengeParams = url.includes('__cf_chl_rt_tk') || 
                                     url.includes('challenge-platform');
          
          return challengeElements.length === 0 && !hasChallengeParams;
        });
        
        if (isResolved) {
          console.log('✅ Desafío de Cloudflare resuelto exitosamente');
          await page.waitForTimeout(2000); // Esperar un poco más
          return true;
        }
      }
      
      console.log('⚠️ Desafío detectado pero puede no haberse resuelto completamente');
    }
    
    return resolved;
    
  } catch (error) {
    console.warn('⚠️ Error al manejar desafío de Cloudflare:', error.message);
    // Continuar de todas formas
    return false;
  }
}

// Endpoint principal para visualizar un sitio web
app.post('/api/view-site', async (req, res) => {
  const { url, optimizations } = req.body;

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

    // Navegar a la URL
    await page.goto(url, {
      waitUntil: 'networkidle2',
      timeout: 60000
    });

    // Intentar resolver el desafío de Cloudflare si existe
    await handleCloudflareChallenge(page);

    // Esperar un poco más para que Cloudflare y otros scripts completen
    await page.waitForTimeout(2000);

    // Aplicar optimizaciones si se especifican
    if (optimizations) {
      await applyOptimizations(page, optimizations);
    }

    // Obtener el HTML modificado
    const html = await page.content();

    // Cerrar la página (no el navegador)
    await page.close();

    // Generar ID único para este HTML (antes de procesar para poder usarlo)
    const htmlId = Date.now().toString(36) + Math.random().toString(36).substr(2);
    
    // Procesar el HTML para reemplazar URLs absolutas con proxy
    let processedHtml = processHtmlForProxy(html, url, htmlId);
    
    // Inyectar parche del History API para evitar errores de SecurityError
    processedHtml = injectHistoryPatch(processedHtml, htmlId);
    
    // Guardar en caché (limpiar después de 5 minutos)
    htmlCache.set(htmlId, processedHtml);
    urlCache.set(htmlId, url);
    setTimeout(() => {
      htmlCache.delete(htmlId);
      urlCache.delete(htmlId);
    }, 5 * 60 * 1000);

    res.json({
      success: true,
      htmlId: htmlId,
      url: url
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

// Función para aplicar optimizaciones a la página
async function applyOptimizations(page, optimizations) {
  // Ejecutar scripts de optimización en el contexto de la página
  await page.evaluate((opts) => {
    // Optimización: Remover elementos específicos
    if (opts.removeElements) {
      opts.removeElements.forEach(selector => {
        document.querySelectorAll(selector).forEach(el => el.remove());
      });
    }

    // Optimización: Modificar estilos
    if (opts.modifyStyles) {
      opts.modifyStyles.forEach(({ selector, styles }) => {
        document.querySelectorAll(selector).forEach(el => {
          Object.assign(el.style, styles);
        });
      });
    }

    // Optimización: Inyectar CSS personalizado
    if (opts.injectCSS) {
      const style = document.createElement('style');
      style.textContent = opts.injectCSS;
      document.head.appendChild(style);
    }

    // Optimización: Modificar atributos
    if (opts.modifyAttributes) {
      opts.modifyAttributes.forEach(({ selector, attributes }) => {
        document.querySelectorAll(selector).forEach(el => {
          Object.keys(attributes).forEach(attr => {
            el.setAttribute(attr, attributes[attr]);
          });
        });
      });
    }

    // Optimización: Ejecutar scripts personalizados
    if (opts.customScript) {
      try {
        eval(opts.customScript);
      } catch (e) {
        console.error('Error en script personalizado:', e);
      }
    }
  }, optimizations);
}

// Función auxiliar para procesar una URL
function processUrl(url, baseUrl, baseUrlObj, htmlId) {
  // Ignorar URLs especiales (data:, javascript:, mailto:, etc.)
  if (url.startsWith('data:') || url.startsWith('javascript:') || url.startsWith('mailto:') || 
      url.startsWith('tel:') || url.startsWith('#') || url === '' || !url) {
    return url;
  }

  try {
    let fullUrl;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      fullUrl = url;
    } else if (url.startsWith('//')) {
      fullUrl = baseUrlObj.protocol + url;
    } else if (url.startsWith('/')) {
      fullUrl = baseUrlObj.origin + url;
      // Para URLs relativas que pueden ser rutas del servidor (como /cdn-cgi/...)
      // Añadir htmlId como parámetro para poder rastrearlas
      if (htmlId && (url.includes('/cdn-cgi/') || url.includes('/api/'))) {
        return `${url}${url.includes('?') ? '&' : '?'}htmlId=${htmlId}`;
      }
    } else {
      fullUrl = new URL(url, baseUrl).href;
    }
    return `/api/proxy-resource?url=${encodeURIComponent(fullUrl)}`;
  } catch (e) {
    // Si hay error al procesar la URL, devolverla sin modificar
    return url;
  }
}

// Función para procesar HTML y reemplazar URLs con proxy
function processHtmlForProxy(html, baseUrl, htmlId) {
  const baseUrlObj = new URL(baseUrl);
  
  // Reemplazar URLs en href
  html = html.replace(/href=["']([^"']+)["']/gi, (match, url) => {
    const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
    return `href="${processed}"`;
  });

  // Reemplazar URLs en src
  html = html.replace(/src=["']([^"']+)["']/gi, (match, url) => {
    const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
    return `src="${processed}"`;
  });

  // Reemplazar URLs en data-src (lazy loading)
  html = html.replace(/data-src=["']([^"']+)["']/gi, (match, url) => {
    const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
    return `data-src="${processed}"`;
  });

  // Reemplazar URLs en action (formularios)
  html = html.replace(/action=["']([^"']+)["']/gi, (match, url) => {
    const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
    return `action="${processed}"`;
  });

  // Reemplazar URLs en estilos inline (url())
  html = html.replace(/url\(["']?([^"')]+)["']?\)/gi, (match, url) => {
    const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
    return `url("${processed}")`;
  });

  // Reemplazar URLs en atributos srcset
  html = html.replace(/srcset=["']([^"']+)["']/gi, (match, srcset) => {
    const urls = srcset.split(',').map(item => {
      const parts = item.trim().split(/\s+/);
      const url = parts[0];
      const descriptor = parts[1] || '';
      const processed = processUrl(url, baseUrl, baseUrlObj, htmlId);
      return descriptor ? `${processed} ${descriptor}` : processed;
    });
    return `srcset="${urls.join(', ')}"`;
  });

  return html;
}

// Función para inyectar parche del History API y proxy de URLs
function injectHistoryPatch(html, htmlId) {
  const historyPatch = `
    <script>
      (function() {
        // Parche para Cloudflare: Manejar errores de "Cannot set properties of undefined"
        (function() {
          'use strict';
          
          // Interceptar errores de asignación a undefined
          const originalError = window.onerror;
          window.onerror = function(msg, url, line, col, error) {
            // Si es el error específico de Cloudflare, silenciarlo
            if (msg && msg.includes('Cannot set properties of undefined')) {
              console.warn('Cloudflare error intercepted and silenced:', msg);
              return true; // Prevenir que el error se propague
            }
            // Para otros errores, usar el handler original
            if (originalError) {
              return originalError.apply(this, arguments);
            }
            return false;
          };
          
          // Parche más agresivo: Interceptar todas las asignaciones de propiedades
          // Esto es necesario porque Cloudflare usa código ofuscado que intenta
          // establecer propiedades en objetos que pueden ser undefined
          const safeSetProperty = function(obj, prop, value) {
            try {
              if (obj === undefined || obj === null) {
                // Crear un objeto vacío si intentamos asignar a undefined
                console.warn('Attempted to set property on undefined/null, creating object:', prop);
                return {};
              }
              obj[prop] = value;
              return obj;
            } catch (e) {
              console.warn('Error setting property:', prop, e);
              return obj || {};
            }
          };
          
          // Parche para Object.defineProperty
          const originalDefineProperty = Object.defineProperty;
          Object.defineProperty = function(obj, prop, descriptor) {
            try {
              if (obj === undefined || obj === null) {
                console.warn('Object.defineProperty called on undefined/null, creating object:', prop);
                // Crear un objeto nuevo en lugar de fallar
                const newObj = {};
                try {
                  return originalDefineProperty.call(this, newObj, prop, descriptor);
                } catch (e) {
                  // Si aún falla, simplemente asignar la propiedad
                  newObj[prop] = descriptor.value;
                  return newObj;
                }
              }
              return originalDefineProperty.call(this, obj, prop, descriptor);
            } catch (e) {
              // Si falla, intentar asignación directa
              try {
                if (descriptor && 'value' in descriptor) {
                  obj[prop] = descriptor.value;
                }
                return obj;
              } catch (e2) {
                console.warn('Error in defineProperty fallback:', prop, e2);
                return obj || {};
              }
            }
          };
          
          // Parche para Object.defineProperties
          const originalDefineProperties = Object.defineProperties;
          Object.defineProperties = function(obj, props) {
            try {
              if (obj === undefined || obj === null) {
                console.warn('Object.defineProperties called on undefined/null, creating object');
                obj = {};
              }
              return originalDefineProperties.call(this, obj, props);
            } catch (e) {
              // Fallback: asignar propiedades directamente
              try {
                if (obj === undefined || obj === null) {
                  obj = {};
                }
                for (const prop in props) {
                  if (props[prop] && 'value' in props[prop]) {
                    obj[prop] = props[prop].value;
                  }
                }
                return obj;
              } catch (e2) {
                console.warn('Error in defineProperties fallback:', e2);
                return obj || {};
              }
            }
          };
          
          // Interceptar errores no capturados específicos de Cloudflare
          window.addEventListener('error', function(event) {
            if (event.message && event.message.includes('Cannot set properties of undefined')) {
              event.preventDefault();
              event.stopPropagation();
              console.warn('Cloudflare error prevented:', event.message);
              return false;
            }
          }, true);
          
          // Parche adicional: Interceptar Promise rejections no manejadas
          window.addEventListener('unhandledrejection', function(event) {
            if (event.reason && event.reason.message && 
                event.reason.message.includes('Cannot set properties of undefined')) {
              event.preventDefault();
              console.warn('Cloudflare promise rejection prevented:', event.reason.message);
            }
          });
          
          // Crear un objeto global seguro para Cloudflare
          // Cloudflare a veces espera ciertos objetos globales
          if (typeof window !== 'undefined') {
            // Asegurar que window tenga propiedades básicas
            if (!window.self) {
              window.self = window;
            }
            if (!window.top) {
              window.top = window;
            }
            if (!window.parent) {
              window.parent = window;
            }
            
            // Crear un objeto stub para propiedades dinámicas que Cloudflare pueda necesitar
            const cloudflareStub = {};
            Object.setPrototypeOf(cloudflareStub, null);
            
            // Interceptar accesos a propiedades que pueden no existir
            const originalGetOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
            Object.getOwnPropertyDescriptor = function(obj, prop) {
              try {
                if (obj === undefined || obj === null) {
                  return undefined;
                }
                return originalGetOwnPropertyDescriptor.call(this, obj, prop);
              } catch (e) {
                return undefined;
              }
            };
          }
          
        })();

        // Obtener la URL base del documento actual
        const currentUrl = window.location.href;
        // Soporta tanto /view/ como /api/view/ para compatibilidad
        const baseUrl = currentUrl.split('/view/')[0] || currentUrl.split('/api/view/')[0] || window.location.origin;
        const htmlId = '${htmlId}';
        
        // Función para convertir URLs relativas a proxy
        function toProxyUrl(url) {
          if (!url || url.startsWith('data:') || url.startsWith('javascript:') || 
              url.startsWith('mailto:') || url.startsWith('tel:') || url.startsWith('#')) {
            return url;
          }
          
          try {
            let fullUrl;
            if (url.startsWith('http://') || url.startsWith('https://')) {
              fullUrl = url;
            } else if (url.startsWith('//')) {
              fullUrl = window.location.protocol + url;
            } else if (url.startsWith('/')) {
              // Para URLs relativas, necesitamos la URL original del sitio
              // Por ahora, intentar construirla desde el contexto
              const origin = new URL(currentUrl).origin;
              fullUrl = origin + url;
            } else {
              fullUrl = new URL(url, currentUrl).href;
            }
            return baseUrl + '/api/proxy-resource?url=' + encodeURIComponent(fullUrl);
          } catch (e) {
            return url;
          }
        }

        // Interceptar fetch para redirigir a proxy
        const originalFetch = window.fetch;
        window.fetch = function(url, options) {
          if (typeof url === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')) {
            url = toProxyUrl(url);
          }
          return originalFetch.call(this, url, options);
        };

        // Interceptar XMLHttpRequest
        const originalXHROpen = XMLHttpRequest.prototype.open;
        XMLHttpRequest.prototype.open = function(method, url, ...args) {
          if (typeof url === 'string' && !url.startsWith('data:') && !url.startsWith('blob:')) {
            url = toProxyUrl(url);
          }
          return originalXHROpen.call(this, method, url, ...args);
        };

        // Parchear history.replaceState para evitar errores con URLs vacías
        const originalReplaceState = history.replaceState;
        history.replaceState = function(state, title, url) {
          try {
            // Si la URL está vacía o es inválida, usar la URL actual
            if (!url || url === '' || url === 'undefined') {
              url = window.location.href;
            }
            // Validar que la URL sea del mismo origen o relativa
            try {
              new URL(url, window.location.href);
            } catch (e) {
              url = window.location.href;
            }
            return originalReplaceState.call(history, state, title, url);
          } catch (e) {
            // Si aún falla, intentar con la URL actual
            try {
              return originalReplaceState.call(history, state, title, window.location.href);
            } catch (e2) {
              console.warn('History API error patched:', e2);
              // Silenciar el error para que no rompa la aplicación
            }
          }
        };

        // Parchear history.pushState también
        const originalPushState = history.pushState;
        history.pushState = function(state, title, url) {
          try {
            if (!url || url === '' || url === 'undefined') {
              url = window.location.href;
            }
            try {
              new URL(url, window.location.href);
            } catch (e) {
              url = window.location.href;
            }
            return originalPushState.call(history, state, title, url);
          } catch (e) {
            try {
              return originalPushState.call(history, state, title, window.location.href);
            } catch (e2) {
              console.warn('History API error patched:', e2);
            }
          }
        };
      })();
    </script>
  `;

  // Insertar el parche justo después de <head> o al inicio del body
  if (html.includes('</head>')) {
    return html.replace('</head>', historyPatch + '</head>');
  } else if (html.includes('<body')) {
    return html.replace('<body', historyPatch + '<body');
  } else {
    return historyPatch + html;
  }
}

// Almacenar la URL base para cada htmlId
const urlCache = new Map();

// Endpoint para servir el HTML procesado directamente (ruta pública, no API)
app.get('/view/:htmlId', (req, res) => {
  const { htmlId } = req.params;
  const html = htmlCache.get(htmlId);
  const baseUrl = urlCache.get(htmlId);

  if (!html) {
    return res.status(404).send(`
      <!DOCTYPE html>
      <html lang="es">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Error - Contenido no encontrado</title>
        <style>
          body {
            font-family: Arial, sans-serif;
            display: flex;
            justify-content: center;
            align-items: center;
            height: 100vh;
            margin: 0;
            background: #f5f5f5;
          }
          .error-container {
            text-align: center;
            padding: 40px;
            background: white;
            border-radius: 10px;
            box-shadow: 0 2px 10px rgba(0,0,0,0.1);
          }
          h1 { color: #e74c3c; }
          a {
            color: #3498db;
            text-decoration: none;
            margin-top: 20px;
            display: inline-block;
          }
        </style>
      </head>
      <body>
        <div class="error-container">
          <h1>⚠️ Contenido no encontrado</h1>
          <p>El contenido solicitado ya no está disponible o ha expirado.</p>
          <p>Por favor, vuelve a cargar el sitio desde la página principal.</p>
          <a href="/">← Volver al inicio</a>
        </div>
      </body>
      </html>
    `);
  }

  res.set({
    'Content-Type': 'text/html; charset=utf-8',
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-ancestors 'self' *;",
    'Access-Control-Allow-Origin': '*'
  });

  res.send(html);
});

// Mantener el endpoint de API para compatibilidad
app.get('/api/view/:htmlId', (req, res) => {
  const { htmlId } = req.params;
  res.redirect(`/view/${htmlId}`);
});

// Endpoint para manejar rutas relativas que no pasan por el proxy
app.get('/cdn-cgi/*', async (req, res) => {
  // Obtener el htmlId de la query string o del referer
  const htmlId = req.query.htmlId || req.headers.referer?.match(/\/api\/view\/([^\/\?]+)/)?.[1];
  
  if (!htmlId) {
    return res.status(404).json({ error: 'No se pudo determinar la URL base' });
  }

  const baseUrl = urlCache.get(htmlId);
  if (!baseUrl) {
    return res.status(404).json({ error: 'Sesión expirada' });
  }

  // Construir la URL completa
  const fullPath = req.path;
  const fullUrl = new URL(fullPath, baseUrl).href;

  // Redirigir al proxy
  res.redirect(`/api/proxy-resource?url=${encodeURIComponent(fullUrl)}`);
});

// Función para determinar el tipo MIME basado en la URL
function getContentType(url, defaultType = 'application/octet-stream') {
  const urlLower = url.toLowerCase();
  
  if (urlLower.endsWith('.js') || urlLower.includes('.js?')) {
    return 'application/javascript; charset=utf-8';
  }
  if (urlLower.endsWith('.css') || urlLower.includes('.css?')) {
    return 'text/css; charset=utf-8';
  }
  if (urlLower.match(/\.(jpg|jpeg|png|gif|webp|svg|ico)$/i)) {
    if (urlLower.endsWith('.svg')) return 'image/svg+xml';
    if (urlLower.endsWith('.ico')) return 'image/x-icon';
    return defaultType;
  }
  if (urlLower.endsWith('.json')) {
    return 'application/json; charset=utf-8';
  }
  if (urlLower.endsWith('.html') || urlLower.endsWith('.htm')) {
    return 'text/html; charset=utf-8';
  }
  if (urlLower.endsWith('.woff') || urlLower.endsWith('.woff2')) {
    return 'font/woff2';
  }
  
  return defaultType;
}

// Endpoint proxy para recursos (CSS, JS, imágenes, etc.) - evita CORS
app.get('/api/proxy-resource', async (req, res) => {
  const { url } = req.query;

  if (!url) {
    return res.status(400).json({ error: 'URL es requerida' });
  }

  try {
    const response = await axios.get(url, {
      responseType: 'arraybuffer',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': url
      },
      timeout: 15000,
      maxRedirects: 5,
      validateStatus: (status) => status < 500 // Aceptar códigos de estado < 500
    });

    // Determinar el tipo de contenido
    let contentType = response.headers['content-type'];
    
    // Si no hay content-type o es genérico, intentar determinarlo por la URL
    if (!contentType || contentType.includes('text/html') || contentType.includes('application/octet-stream')) {
      contentType = getContentType(url, contentType || 'application/octet-stream');
    }
    
    // Asegurar que los JavaScript tengan el tipo correcto
    if (url.includes('.js') || url.includes('api.js') || url.includes('turnstile')) {
      contentType = 'application/javascript; charset=utf-8';
    }
    
    res.set({
      'Content-Type': contentType,
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Expose-Headers': 'Content-Type',
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff'
    });

    res.send(response.data);
  } catch (error) {
    console.error('Error al obtener recurso:', url, error.message);
    
    // Si es un error 404 o similar, devolver un error apropiado
    if (error.response) {
      res.status(error.response.status).json({ 
        error: 'Error al obtener el recurso',
        status: error.response.status 
      });
    } else {
      res.status(500).json({ 
        error: 'Error al obtener el recurso',
        message: error.message 
      });
    }
  }
});

// Endpoint para obtener screenshot del sitio
app.post('/api/screenshot', async (req, res) => {
  const { url, width = 1920, height = 1080 } = req.body;

  if (!url) {
    return res.status(400).json({ error: 'URL es requerida' });
  }

  let page = null;
  try {
    const browser = await getBrowser();
    page = await browser.newPage();
    
    await page.setViewport({ width: parseInt(width), height: parseInt(height) });
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    
    const screenshot = await page.screenshot({ 
      type: 'png',
      fullPage: true 
    });
    
    await page.close();
    
    res.set('Content-Type', 'image/png');
    res.send(screenshot);
  } catch (error) {
    console.error('Error al tomar screenshot:', error);
    if (page) {
      await page.close().catch(() => {});
    }
    res.status(500).json({ error: 'Error al tomar screenshot', message: error.message });
  }
});

// Endpoint de salud
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Servidor funcionando correctamente' });
});

// Cerrar navegador al cerrar la aplicación
process.on('SIGINT', async () => {
  console.log('\nCerrando navegador...');
  if (browserInstance) {
    await browserInstance.close();
  }
  process.exit(0);
});

app.listen(PORT, () => {
  console.log(`🚀 Servidor headless browser corriendo en http://localhost:${PORT}`);
  console.log(`📡 Endpoints disponibles:`);
  console.log(`   POST /api/view-site - Visualizar sitio web`);
  console.log(`   POST /api/screenshot - Obtener screenshot`);
  console.log(`   GET  /api/proxy-resource - Proxy de recursos`);
  console.log(`   GET  /health - Estado del servidor`);
});

