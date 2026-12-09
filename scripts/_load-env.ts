// Підвантажує змінні середовища для скриптів (tsx сам файл не читає). Імпортувати першим.
// За замовчуванням це .env.local; інше середовище задає змінна ENV_FILE, наприклад:
//   ENV_FILE=.env.staging.local npm run db:migrate
import { loadScriptEnv } from "./_env-file";

try {
  const file = loadScriptEnv();
  if (file) {
    console.log(`Змінні середовища з файлу ${file} (APP_ENV=${process.env.APP_ENV}).`);
  }
} catch (error) {
  // Без цього Node показав би стек помилки замість одного зрозумілого рядка.
  console.error("Помилка:", error instanceof Error ? error.message : error);
  process.exit(1);
}
