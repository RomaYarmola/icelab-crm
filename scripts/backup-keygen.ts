import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { generateX25519Identity, identityToRecipient } from "age-encryption";

// Пара ключів шифрування резервних копій (B7a, D252). Запускає розробник на своєму Mac:
//
//   npm run backup:keygen
//
// Приватний ключ записується у файл у домашній папці (не в репозиторій і не на екран), публічний
// виводиться на екран. Приватний ключ скопіюйте в менеджер паролів (ваш і Романа), а файл видаліть.
// Тип ключа X25519: його розуміє програма `age` у GitHub Actions.

async function main() {
  const file = join(homedir(), "icelab-backup-age-key.txt");
  if (existsSync(file)) {
    throw new Error(
      `Файл ${file} уже є. Якщо ключ уже збережено в менеджері паролів, видаліть файл і повторіть.`,
    );
  }
  const identity = await generateX25519Identity();
  const recipient = await identityToRecipient(identity);
  writeFileSync(
    file,
    `# Приватний ключ резервних копій IceLab CRM. Публічний: ${recipient}\n${identity}\n`,
    {
      mode: 0o600,
    },
  );
  console.log("Публічний ключ (секрет GitHub BACKUP_AGE_PUBLIC_KEY):");
  console.log(recipient);
  console.log(`\nПриватний ключ записано у файл ${file} (на екран не виводиться).`);
  console.log("Скопіюйте його вміст у менеджер паролів (ваш і Романа), потім видаліть файл.");
}

main().catch((error: unknown) => {
  console.error("Помилка:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
