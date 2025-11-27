# 🌐 Headless Proxy Viewer

Sistema de visualización de sitios web con **proxy transparente** que intercepta todas las peticiones y las redirige a través del backend para evitar problemas de CORS.

## 🚀 Características

- ✅ **Proxy transparente**: Intercepta automáticamente todas las peticiones (fetch, XHR, recursos)
- ✅ **Sin problemas de CORS**: Todas las peticiones pasan por el backend
- ✅ **Resolución automática de Cloudflare**: Maneja desafíos de Turnstile automáticamente
- ✅ **Puppeteer integrado**: Carga sitios web reales con navegador headless
- ✅ **Interceptación completa**: fetch, XMLHttpRequest, y recursos estáticos

## 📋 Requisitos

- Node.js 16 o superior
- npm o yarn

## 🔧 Instalación

1. Navega a la carpeta del proyecto:
```bash
cd headless-proxy
```

2. Instala las dependencias:
```bash
npm install
```

## 🎯 Uso

### Iniciar el servidor

```bash
npm start
```

El servidor se iniciará en `http://localhost:3000`

### Usar la interfaz web

1. Abre tu navegador y ve a `http://localhost:3000`
2. Ingresa la URL del sitio que deseas visualizar (ej: `https://chat.openai.com`)
3. Haz clic en "Cargar Sitio con Proxy"
4. Espera a que se cargue (puede tardar unos segundos si hay Cloudflare)
5. Haz clic en "Abrir Sitio en Nueva Ventana"

## 🔄 Cómo Funciona

### Flujo del Proxy Transparente

1. **Backend carga el sitio con Puppeteer**
   - Usa Puppeteer para cargar el sitio web real
   - Resuelve desafíos de Cloudflare automáticamente

2. **Inyección del proxy**
   - Se inyecta un script JavaScript que intercepta:
     - `window.fetch()` - Todas las peticiones fetch
     - `XMLHttpRequest` - Todas las peticiones AJAX
     - Recursos estáticos (imágenes, CSS, JS)

3. **Redirección al backend**
   - Todas las peticiones se redirigen a `/api/proxy`
   - El backend actúa como proxy y hace la petición real
   - La respuesta se devuelve al frontend sin problemas de CORS

4. **Visualización**
   - El sitio se muestra en `/view/:htmlId`
   - Todas las peticiones continúan pasando por el proxy
   - No hay errores de CORS

## 📡 Endpoints API

### `POST /api/load-site`
Carga un sitio web con proxy transparente inyectado.

**Body:**
```json
{
  "url": "https://chat.openai.com"
}
```

**Response:**
```json
{
  "success": true,
  "htmlId": "abc123xyz",
  "url": "https://chat.openai.com",
  "message": "Sitio cargado con proxy transparente inyectado"
}
```

### `GET /view/:htmlId`
Sirve la página procesada con el proxy inyectado. Todas las peticiones pasan por el backend.

### `GET /api/proxy?url=...`
Endpoint proxy que maneja todas las peticiones interceptadas.

**Parámetros:**
- `url`: URL de la petición original
- `X-Original-URL`: Header opcional con la URL original

### `GET /health`
Verifica el estado del servidor.

## 🔍 Interceptación de Peticiones

El proxy intercepta automáticamente:

### Fetch API
```javascript
// Esta petición:
fetch('https://api.ejemplo.com/data')

// Se convierte en:
fetch('/api/proxy?url=https://api.ejemplo.com/data')
```

### XMLHttpRequest
```javascript
// Esta petición:
xhr.open('GET', 'https://api.ejemplo.com/data')

// Se convierte en:
xhr.open('GET', '/api/proxy?url=https://api.ejemplo.com/data')
```

### Recursos Estáticos
```html
<!-- Este recurso: -->
<img src="https://ejemplo.com/image.jpg">

<!-- Se convierte en: -->
<img src="/api/proxy?url=https://ejemplo.com/image.jpg">
```

## ⚙️ Configuración

### Modo Headless

Por defecto, el navegador se muestra (headless: false) para debugging. Para producción, cambia en `server.js`:

```javascript
browserInstance = await puppeteer.launch({
  headless: true, // Cambiar a true para ocultar el navegador
  // ...
});
```

### Timeout de Peticiones

El timeout por defecto es de 30 segundos. Puedes ajustarlo en el endpoint `/api/proxy`.

## 🐛 Solución de Problemas

### Error: "Failed to launch browser"
- Asegúrate de tener todas las dependencias de Puppeteer instaladas
- En Linux, instala las dependencias necesarias (ver README principal)

### Las peticiones no se interceptan
- Verifica que el script del proxy se haya inyectado correctamente
- Revisa la consola del navegador para ver los logs `[Proxy]`
- Asegúrate de que el sitio cargado esté usando `/view/:htmlId`

### Cloudflare no se resuelve
- El sistema intenta resolver Cloudflare automáticamente
- Algunos desafíos complejos pueden requerir interacción manual
- Aumenta el tiempo de espera si es necesario

## 📝 Notas

- Las páginas se mantienen abiertas en Puppeteer para mantener el estado
- El proxy intercepta todas las peticiones, incluyendo APIs y recursos
- Los WebSockets no se interceptan por defecto (pueden necesitar configuración especial)
- El caché se limpia automáticamente cada 10 minutos

## 🔒 Seguridad

- El proxy actúa como intermediario para todas las peticiones
- Se recomienda usar en entornos controlados
- Las cookies y sesiones se mantienen a través del proxy

## 📄 Licencia

ISC

