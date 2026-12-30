/**
 * Телефони (D47): зберігаємо у вигляді E.164 (`+380501234567`, так вимагає база), а вводити
 * можна як завгодно: `050 123 45 67`, `(050) 123-45-67`, `+38 050 123 45 67`, `380501234567`.
 * Чисті функції без бази.
 */

/** Довжина E.164 без плюса: від 8 до 15 цифр (так само, як `client_contacts_phone_e164` у базі). */
const E164_PATTERN = /^\+[0-9]{8,15}$/;

/**
 * Приводить введений телефон до E.164 або повертає `null`, якщо номер не вдалося розпізнати.
 * Українські номери без коду країни (`050…`, `50…`, `8050…`) доповнюються до `+380…`.
 * Номер без плюса, який не схожий на український, не вгадуємо: потрібен `+` або `00`.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;

  const typed = trimmed.replace(/\D/g, "");
  // Зайвий нуль після коду країни: «+380 050 123 45 67» (D439).
  const digits = typed.replace(/^(00)?3800(\d{9})$/, "$1380$2");
  if (digits === "") return null;
  // Коду країни з нуля не буває: «+050 123 45 67» це український номер із зайвим плюсом.
  const hasPlus = trimmed.startsWith("+") && !digits.startsWith("0");

  let result: string | null = null;
  if (hasPlus) {
    result = `+${digits}`;
  } else if (digits.startsWith("00")) {
    // Міжнародний префікс: 00380… означає +380…
    result = `+${digits.slice(2)}`;
  } else if (digits.length === 12 && digits.startsWith("380")) {
    result = `+${digits}`;
  } else if (digits.length === 11 && digits.startsWith("80")) {
    // 8 0XX XXX XX XX: старий міжміський префікс 8
    result = `+3${digits}`;
  } else if (digits.length === 10 && digits.startsWith("0")) {
    result = `+38${digits}`;
  } else if (digits.length === 9 && /^[1-9]/.test(digits)) {
    // 50 123 45 67: без нуля на початку
    result = `+380${digits}`;
  }

  return result !== null && E164_PATTERN.test(result) ? result : null;
}

/** Мінімальна кількість цифр для пошуку за телефоном (менше дає забагато збігів). */
export const MIN_PHONE_SEARCH_DIGITS = 3;

/**
 * Цифри з пошукового запиту для пошуку частини номера. Повертає `null`, якщо запит не схожий на
 * телефон: цифр менше трьох або в запиті є літери (тоді це пошук за назвою чи кодом).
 */
export function phoneSearchDigits(query: string): string | null {
  if (/[\p{L}]/u.test(query)) return null;
  const digits = query.replace(/\D/g, "");
  return digits.length >= MIN_PHONE_SEARCH_DIGITS ? digits : null;
}

/** Телефон для показу: `+380501234567` дає «+38 050 123 45 67». Чужі номери повертаємо як є. */
export function formatPhone(phone: string): string {
  const match = /^\+380([0-9]{2})([0-9]{3})([0-9]{2})([0-9]{2})$/.exec(phone);
  return match ? `+38 0${match[1]} ${match[2]} ${match[3]} ${match[4]}` : phone;
}

/**
 * Український номер у тексті: «+380501234567», «+380 50 123 45 67», «(050) 123-45-67», «0501234567».
 * Довші числа (номер ТТН з 14 цифр) не зачіпаємо: перед і після номера не може бути цифри.
 */
const PHONE_LIKE =
  /(?<!\d)(?:\+?38[\s-]?)?\(?0[\s-]?\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/g;
/** Ідентифікатори записів (UUID): їхні групи цифр не телефони, тому їх не чіпаємо. */
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** Маска телефону для журналів (ТЗ §12): лишаємо початок і дві останні цифри, «+380*******67». */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 9) return phone;
  const head = phone.trim().startsWith("+") ? `+${digits.slice(0, 3)}` : digits.slice(0, 3);
  return `${head}${"*".repeat(digits.length - 5)}${digits.slice(-2)}`;
}

/** Маскує всі схожі на телефон числа в тексті (тексти помилок для журналів). */
export function maskPhonesInText(text: string): string {
  // Регулярний вираз у дужках: split лишає самі UUID на непарних місцях.
  return text
    .split(UUID)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(PHONE_LIKE, maskPhone)))
    .join("");
}
