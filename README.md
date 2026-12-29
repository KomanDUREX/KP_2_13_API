# KP_2_13_API — TaskFlow D1 CRUD
Окремий Worker для КП 2/13. Не публікувати незахищений API.
## Запуск локально
```sh
npm install
npx wrangler d1 migrations apply DB --local
npx wrangler dev --port 8787 --ip 127.0.0.1
```
DB — binding бази taskflow-db-2-13. Міграції 0001_initial.sql та 0002_add_due_date.sql.
GET /api/health, CRUD /api/projects та /api/tasks, GET /api/statistics.
Фільтри status, priority, q; пагінація limit (1–100), offset (0–100000).
Дедлайн: YYYY-MM-DD або null. DELETE повертає 204; ON DELETE SET NULL зберігає завдання.
Тест: npm test -- --run. Для повної перевірки з Chrome: node verify-all.mjs
(поряд із каталогом server потрібні client, Node.js, Chrome для Windows та встановлені залежності; порти 8787 і 5173 мають бути вільні).