# 🤖 Puppeteer ChatGPT

Proyecto simple para abrir y controlar ChatGPT usando Puppeteer.

## 🚀 Características

- ✅ Abre ChatGPT en un navegador controlado por Puppeteer
- ✅ Obtiene el HTML de la página
- ✅ Toma screenshots
- ✅ Controla el navegador desde la API
- ✅ Interfaz web simple y fácil de usar

## 📋 Requisitos

- Node.js 16 o superior
- npm o yarn

## 🔧 Instalación

1. Navega a la carpeta del proyecto:
```bash
cd puppeteer-chatgpt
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

El servidor se iniciará en `http://localhost:3002`

### Usar la interfaz web

1. Abre tu navegador y ve a `http://localhost:3002`
2. Haz clic en "Abrir ChatGPT" para abrir ChatGPT en el navegador de Puppeteer
3. Usa los otros botones para:
   - Ver el HTML de la página
   - Tomar screenshots
   - Cerrar el navegador

## 📡 Endpoints API

### `GET /open`
Abre ChatGPT en el navegador de Puppeteer.

**Response:**
```json
{
  "success": true,
  "message": "ChatGPT abierto en el navegador de Puppeteer",
  "url": "https://chat.openai.com"
}
```

### `GET /html`
Obtiene el HTML completo de la página de ChatGPT.

**Response:** HTML de la página

### `GET /screenshot`
Toma un screenshot de la página actual.

**Response:** Imagen PNG

### `GET /close`
Cierra el navegador de Puppeteer.

**Response:**
```json
{
  "success": true,
  "message": "Navegador cerrado"
}
```

### `GET /health`
Verifica el estado del servidor.

**Response:**
```json
{
  "status": "ok",
  "message": "Servidor funcionando",
  "browserOpen": true,
  "pageOpen": true
}
```

## ⚙️ Configuración

### Modo Headless

Por defecto, el navegador se muestra (`headless: false`). Para ocultarlo, cambia en `server.js`:

```javascript
browserInstance = await puppeteer.launch({
  headless: true, // Ocultar el navegador
  // ...
});
```

### Puerto

El puerto por defecto es `3002`. Puedes cambiarlo:

```bash
PORT=3003 npm start
```

O modificando la constante `PORT` en `server.js`.

## 🐛 Solución de Problemas

### Error: "Failed to launch browser"
- Asegúrate de tener todas las dependencias de Puppeteer instaladas
- En Linux, puede ser necesario instalar dependencias adicionales

### El navegador no se abre
- Verifica que no haya otro proceso usando el puerto
- Asegúrate de que `headless: false` esté configurado si quieres ver el navegador

### ChatGPT no carga
- Verifica tu conexión a internet
- Algunos sitios pueden tener protección anti-bot
- Aumenta el timeout si es necesario

## 📝 Notas

- El navegador se mantiene abierto mientras el servidor esté corriendo
- Puedes reutilizar la misma instancia del navegador para múltiples operaciones
- El navegador se cierra automáticamente al cerrar el servidor (Ctrl+C)

## 📄 Licencia

ISC



