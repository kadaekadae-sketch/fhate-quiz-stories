# F.HATE — Вгадай пісню

## Запуск
1. Встанови Node.js 16+ (https://nodejs.org)
2. У папці проєкту: `node server.js`  (або `npm start`)
3. Відкрий http://localhost:3000

## Куди класти файли
- `songs/`  — обрізані уривки (mp3/ogg/wav/m4a). **Назва файлу = назва пісні**: `Моя пісня.mp3`
- `covers/` — обкладинки (jpg/png/webp) з **такою самою назвою**: `Моя пісня.jpg`
- Мінімум 2 пісні; 4+ — щоб було 4 варіанти. Раунд = до 10 пісень. Нічого перезапускати не треба.

## Безкоштовний деплой (Render, без вашого ПК)
1. Залий вміст папки проєкту (server.js, package.json, public/, songs/, covers/) у новий репозиторій на github.com (Add file → Upload files).
2. render.com → New → Web Service → підключи репозиторій → Instance Type: Free. Build: `npm install`, Start: `npm start`.
3. Отримаєш посилання `*.onrender.com`. Нові пісні: додай у GitHub — Render оновить сам.
Безкоштовний сервіс засинає після ~15 хв без відвідувачів; перший вхід після паузи вантажиться до хвилини.
