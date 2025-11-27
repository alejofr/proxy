# 🌐 Headless Browser Viewer

Sistema backend para visualizar sitios web sin problemas de CORS usando Puppeteer. Permite aplicar optimizaciones a la interfaz del sitio antes de mostrarlo.

## 🚀 Características

- ✅ Visualización de sitios web sin problemas de CORS
- ✅ Proxy automático de recursos (CSS, JS, imágenes)
- ✅ Optimizaciones personalizables de la interfaz
- ✅ Captura de screenshots
- ✅ Interfaz web moderna y fácil de usar
- ✅ Reutilización de instancias del navegador para mejor rendimiento

## 📋 Requisitos

- Node.js 16 o superior
- npm o yarn

## 🔧 Instalación

1. Navega a la carpeta del proyecto:
```bash
cd headless-browser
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

O en modo desarrollo con auto-reload:
```bash
npm run dev
```

El servidor se iniciará en `http://localhost:3000`

### Usar la interfaz web

1. Abre tu navegador y ve a `http://localhost:3000`
2. Ingresa la URL del sitio que deseas visualizar
3. (Opcional) Selecciona las optimizaciones que deseas aplicar
4. Haz clic en "Visualizar Sitio" o "Capturar Screenshot"
5. **Nuevo:** Puedes hacer clic en "Abrir en Nueva Ventana" para abrir la página procesada directamente en una nueva pestaña

### Acceso directo a páginas procesadas

Una vez que hayas cargado un sitio, puedes acceder directamente a la página procesada usando:

```
http://localhost:3000/view/:htmlId
```

Donde `:htmlId` es el ID que recibes de la API. Esta ruta sirve el HTML directamente con el proxy inyectado, evitando todos los problemas de CORS.

### Uso mediante API

#### Visualizar un sitio web

```bash
curl -X POST http://localhost:3000/api/view-site \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://ejemplo.com",
    "optimizations": {
      "removeElements": [".ad", "#cookie-banner"],
      "modifyStyles": [
        {
          "selector": "body",
          "styles": { "fontSize": "18px" }
        }
      ],
      "injectCSS": "body { background: #f0f0f0; }",
      "modifyAttributes": [
        {
          "selector": "img",
          "attributes": { "loading": "lazy" }
        }
      ]
    }
  }'
```

#### Capturar screenshot

```bash
curl -X POST http://localhost:3000/api/screenshot \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://ejemplo.com",
    "width": 1920,
    "height": 1080
  }' \
  --output screenshot.png
```

## 📡 Endpoints API

### `POST /api/view-site`
Visualiza un sitio web con optimizaciones opcionales. Devuelve un `htmlId` que puedes usar para acceder a la página.

**Body:**
```json
{
  "url": "https://ejemplo.com",
  "optimizations": {
    "removeElements": [".selector"],
    "modifyStyles": [{"selector": ".class", "styles": {}}],
    "injectCSS": "css personalizado",
    "modifyAttributes": [{"selector": "img", "attributes": {}}]
  }
}
```

**Response:**
```json
{
  "success": true,
  "htmlId": "abc123xyz",
  "url": "https://ejemplo.com"
}
```

### `GET /view/:htmlId`
**Ruta directa para visualizar el sitio web procesado.** 

Esta es la forma recomendada de acceder a las páginas. El HTML se sirve directamente con el proxy inyectado, evitando problemas de CORS.

**Ejemplo:**
```
http://localhost:3000/view/abc123xyz
```

Puedes abrir esta URL directamente en tu navegador o en una nueva ventana/pestaña.

### `POST /api/screenshot`
Captura un screenshot del sitio web.

**Body:**
```json
{
  "url": "https://ejemplo.com",
  "width": 1920,
  "height": 1080
}
```

### `GET /api/proxy-resource?url=...`
Proxy de recursos para evitar problemas de CORS. Este endpoint se usa automáticamente por el HTML procesado.

### `GET /health`
Verifica el estado del servidor.

## ⚙️ Optimizaciones Disponibles

### Remover elementos
Elimina elementos específicos del DOM usando selectores CSS.

### Modificar estilos
Aplica estilos personalizados a elementos específicos.

### Inyectar CSS
Añade CSS personalizado a la página.

### Modificar atributos
Modifica atributos HTML de elementos (ej: `loading="lazy"` en imágenes).

## 🔒 Seguridad

- El servidor actúa como proxy, evitando problemas de CORS
- Los recursos se sirven a través del backend
- Se recomienda usar en entornos controlados

## 🐛 Solución de Problemas

### Error: "Failed to launch browser"
- Asegúrate de tener todas las dependencias de Puppeteer instaladas
- En Linux, puede ser necesario instalar dependencias adicionales:
  ```bash
  sudo apt-get install -y \
    ca-certificates \
    fonts-liberation \
    libappindicator3-1 \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libgcc1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libstdc++6 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    lsb-release \
    wget \
    xdg-utils
  ```

### Timeout al cargar sitios
- Aumenta el timeout en `server.js` (línea con `timeout: 30000`)
- Algunos sitios pueden tardar más en cargar

## 📝 Notas

- El navegador se reutiliza entre peticiones para mejor rendimiento
- Los recursos se cachean por 1 hora
- Se recomienda usar en servidores con suficiente memoria RAM

## 📄 Licencia

ISC

