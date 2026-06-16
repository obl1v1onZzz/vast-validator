# VAST Validator

Минимальный валидатор VAST-ответов по XSD (IAB). Бэкенд гоняет XML через libxml2
(`xmllint-wasm`), фронт на React показывает результат с номерами строк.

## Структура

```
vast-validator/
├─ server.js        # Express API: /api/schemas, /api/validate
├─ schemas/         # XSD-схемы (vast3.xsd уже лежит; кладите сюда vast4.xsd и т.д.)
├─ index.html       # точка входа Vite
├─ web/             # React-фронт (App.jsx, styles.css)
└─ vite.config.js
```

Схемы подхватываются автоматически: любой `*.xsd` из `schemas/` появляется в
выпадающем списке. Имя файла → подпись: `vast3.xsd` → «VAST 3.0».

## Запуск

```bash
npm install

# dev: API (3001) + Vite (5173) с проксированием /api
npm run dev
# открыть http://localhost:5173

# prod: собрать фронт и поднять один сервер
npm run build
npm start          # http://localhost:3001
```

## Ввод

- **Текст** — вставить VAST XML в поле.
- **Ссылка** — указать URL VAST-тега; бэкенд сам его фетчит (CORS не мешает).

## Движок

`xmllint-wasm` — это libxml2, скомпилированный в WebAssembly: та же XSD-валидация,
что у `xmllint`/Xerces, без нативной сборки и внешних бинарей.
