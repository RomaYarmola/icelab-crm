import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, asc, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { withActor } from "@/db/actor";
import { clientContacts, clients, orders, profiles, siteLeads } from "@/db/schema";
import type { AnyPgDatabase } from "@/db/types";
import { normalizePhone } from "@/utils/phone";
import { createOrder } from "../orders";
import type { AppUser } from "../guards";
import { buildDraft } from "./draft";
import { kyivDay, loadDictionaries } from "./prompt";
import { locations } from "@/db/schema";
import type { ParseResult } from "./schema";
import { LOCATION_PENDING_NOTE, QUICK_ORDER_NOTE, REPEAT_CONTACT_NOTE } from "@/constants/intake";
import { loadSiteBoxTypes, planSiteBoxes, siteMoneyNote, siteTotalWarning } from "./site-boxes";

/**
 * Заявки з форми на сайті icelab.com.ua (B11, ТЗ 8.1, D141, D146): сайт надсилає `{lead, message,
 * receivedAt}`, а ми створюємо чернетку замовлення з джерелом «Сайт». Позиції розбираємо простими
 * правилами (без Claude): рядок із «3/16/19 мм» і кілограмами це лід (видів може бути кілька),
 * рядок із `box` це бокс (`site-boxes.ts`), товар із тією ж назвою, що в довіднику CRM, стає
 * позицією замовлення, а решта йде в коментар (D269: чужих товарів у замовленні не буває).
 * Ціни беремо з прайсу CRM, а не з сайту; якщо сума не збігається з тією, що бачив покупець,
 * чернетка про це попереджає.
 * Клієнта шукаємо за телефоном; не знайдений чи їх кілька: чернетка отримує «Новий клієнт», а
 * справжнього обирає менеджер (нового автоматично не створюємо). Однакова заявка (той самий телефон у
 * межах 10 хвилин) повторно чернетку не створює.
 */

const DEDUPE_WINDOW_MS = 10 * 60_000;

const numberLike = z.union([z.number(), z.string()]);

const itemSchema = z
  .object({
    title: z.string().max(300).optional(),
    quantity: numberLike.optional(),
    unit: z.string().max(30).optional(),
    price: numberLike.optional(),
    // Бокс у кошику сайту; незрозуміле значення не відкидає заявку, рядок піде в коментар.
    box: z
      .object({
        mode: z.enum(["rent", "buy", "own"]),
        sizeKg: numberLike.optional(),
        rent: numberLike.optional(),
        deposit: numberLike.optional(),
      })
      .optional()
      .catch(undefined),
  })
  .passthrough();

export const siteLeadSchema = z.object({
  lead: z
    .object({
      /** «замовлення», «заявка», «консультація». */
      type: z.string().max(60).optional(),
      name: z.string().max(200).optional(),
      phone: z.string().min(1, "Вкажіть телефон.").max(40),
      messenger: z.string().max(60).optional(),
      /** Спосіб отримання: «Самовивіз зі складу у Львові», «Нова Пошта», «Доставка». */
      delivery: z.string().max(300).optional(),
      comment: z.string().max(2000).optional(),
      items: z.array(itemSchema).max(30).optional(),
      /** Сума, яку сайт показав покупцю (з заставою за бокс). */
      total: numberLike.optional().catch(undefined),
      /** «Швидке замовлення»: покупець не вказував кількість. */
      quickOrder: z.boolean().optional().catch(undefined),
    })
    .passthrough(),
  message: z.string().max(4000).optional(),
  receivedAt: z.string().max(40).optional(),
});

export type SiteLeadBody = z.infer<typeof siteLeadSchema>;

export type SiteLeadResult =
  | { ok: true; draftId: string; duplicate: boolean }
  | { ok: false; status: 400 | 422 | 503; error: string };

const num = (value: number | string | undefined): number | null => {
  if (value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/** Ключ дублікату: телефон і десятихвилинне вікно (ТЗ 4.7). */
export function dedupeKey(phone: string, at: Date): string {
  const bucket = Math.floor(at.getTime() / DEDUPE_WINDOW_MS);
  return createHash("sha256").update(`${phone}|${bucket}`).digest("hex");
}

/** Чи дві заявки однакові: ті самі дані покупця й кошика, порядок полів не важить. */
const sameLead = (a: unknown, b: unknown): boolean =>
  isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));

/**
 * Та сама заявка з сусіднього десятихвилинного вікна (D452): сайт повторив її за кілька секунд, але
 * вже після межі, тож ключ інший. Інша заявка з того телефону тут не дубль.
 */
async function sameLeadNearby(
  db: AnyPgDatabase,
  phone: string,
  received: Date,
  lead: SiteLeadBody["lead"],
) {
  const at = received.getTime();
  const keys = [at - DEDUPE_WINDOW_MS, at + DEDUPE_WINDOW_MS].map((time) =>
    dedupeKey(phone, new Date(time)),
  );
  const rows = await db.select().from(siteLeads).where(inArray(siteLeads.dedupeKey, keys));
  return rows.find(
    (row) =>
      row.orderId !== null &&
      Math.abs(row.receivedAt.getTime() - at) < DEDUPE_WINDOW_MS &&
      sameLead((row.payload as SiteLeadBody).lead, lead),
  );
}

/** Тип льоду з довідника (D248): код і назва. */
export type IceTypeRef = { code: string; name: string };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Як шукати тип льоду в назві позиції сайту. Назва з міліметрами («16 мм») шукається як число з
 * «мм» чи «mm» (і не всередині іншого числа: «12 мм» не стає «2 мм»); інша назва («Блок»)
 * шукається як початок слова, тож «блоки» теж підходять.
 */
function iceMatcher(name: string): { regex: RegExp; byMm: boolean } {
  const mm = /(\d+)\s*(?:мм|mm)/i.exec(name);
  if (mm) return { regex: new RegExp(`(?:^|[^\\d])${mm[1]}\\s*(?:мм|mm)`, "i"), byMm: true };
  const word = escapeRegExp(name.trim().toLocaleLowerCase("uk"));
  return { regex: new RegExp(`(?:^|[^\\p{L}])${word}`, "iu"), byMm: false };
}

/** Тип льоду за назвою позиції сайту; `null`, якщо це не лід. Спершу типи з міліметрами. */
function iceCodeFromTitle(title: string, iceTypes: IceTypeRef[]): string | null {
  const matchers = iceTypes
    .filter((type) => type.name.trim())
    .map((type) => ({ code: type.code, ...iceMatcher(type.name) }))
    .sort((a, b) => Number(b.byMm) - Number(a.byMm));
  return matchers.find((matcher) => matcher.regex.test(title))?.code ?? null;
}

/** Спосіб доставки за текстом способу отримання. */
export function methodFromText(text: string | undefined): ParseResult["delivery"]["method"] {
  const value = (text ?? "").toLowerCase();
  if (!value) return null;
  if (value.includes("самовивіз")) return "pickup";
  if (value.includes("нова пошта") || value.includes("новою поштою") || value.includes("нп "))
    return "np";
  // Власна доставка: за адресою нашими силами (Роман, 20.11.2026). Автобус та інше: менеджер обере сам.
  if (value.includes("автобус")) return null;
  if (value.includes("достав") || value.includes("кур'єр") || value.includes("курьер")) {
    return "our_delivery";
  }
  return null;
}

/** Нова Пошта: кур'єром за адресою чи на відділення (за текстом способу отримання). */
export function npKindFromText(text: string | undefined): "warehouse" | "courier" {
  return /кур['’ʼ]?єр|курьер|адресн/i.test(text ?? "") ? "courier" : "warehouse";
}

/**
 * Тимчасова локація заявки: львівський склад чи місто Львів у способі отримання, інакше Київ (D146).
 * Остаточний склад обирає менеджер (D152): чернетка отримує позначку, і без неї не підтвердити.
 */
export function locationFromText(text: string | undefined): "kyiv" | "lviv" {
  return /льв[іо]в/i.test(text ?? "") ? "lviv" : "kyiv";
}

/** Товар із довідника CRM: у замовлення потрапляють лише вони (D269). */
export type ProductRef = { code: string; name: string; unit: string };

const itemText = (item: z.infer<typeof itemSchema>): string => {
  const quantity = num(item.quantity);
  return [(item.title ?? "").trim(), quantity !== null ? `× ${quantity}` : null, item.unit]
    .filter(Boolean)
    .join(" ");
};

/** Назва для порівняння: без регістру, лапок і зайвих пробілів. */
const plainName = (name: string) =>
  name
    .toLocaleLowerCase("uk")
    .replace(/[«»"“”]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Рядки заявки: лід за видами (перший у `ice` і `kg`, решта в `extra`), товари з довідника CRM у
 * `products`, а все інше текстом у `rest`. Лід сайт шле в кілограмах, тому рядок у штуках (набір
 * із «16 мм» у назві) це не лід. Товар упізнаємо лише за тією самою назвою й одиницею.
 */
export function summarizeItems(
  items: z.infer<typeof itemSchema>[] | undefined,
  iceTypes: IceTypeRef[],
  catalog: ProductRef[] = [],
) {
  const iceByCode = new Map<string, number>();
  const products: { product_code: string; qty: number }[] = [];
  const rest: string[] = [];
  for (const item of items ?? []) {
    const title = (item.title ?? "").trim();
    const quantity = num(item.quantity);
    const unit = (item.unit ?? "").trim().toLocaleLowerCase("uk");
    const code = unit === "шт" ? null : iceCodeFromTitle(title, iceTypes);
    if (code && quantity) {
      iceByCode.set(code, (iceByCode.get(code) ?? 0) + quantity);
      continue;
    }
    const product = catalog.find(
      (candidate) =>
        plainName(candidate.name) === plainName(title) && (!unit || candidate.unit === unit),
    );
    if (product && quantity) products.push({ product_code: product.code, qty: quantity });
    else if (title || quantity !== null) rest.push(itemText(item));
  }
  const [first, ...others] = [...iceByCode.entries()];
  return {
    kg: first?.[1] ?? null,
    ice: first?.[0] ?? null,
    extra: others.map(([code, kg]) => ({ ice_type: code, kg_sold: kg })),
    products,
    rest,
  };
}

/** Автор чернеток із сайту: перший активний власник (замовлення створює система від його імені). */
async function systemAuthor(db: AnyPgDatabase): Promise<AppUser | null> {
  const [owner] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.role, "owner"), eq(profiles.isActive, true)))
    .orderBy(asc(profiles.createdAt))
    .limit(1);
  if (!owner) return null;
  return {
    id: owner.id,
    email: null,
    fullName: owner.fullName,
    role: "owner",
    locationId: null,
    locationName: null,
  };
}

/** Чи вже була заявка з сайту з цим телефоном (за останні 180 днів, перед цією). */
async function hadEarlierLead(
  db: AnyPgDatabase,
  phone: string,
  beforeId: string,
): Promise<boolean> {
  const since = new Date(Date.now() - 180 * 86_400_000);
  const rows = await db
    .select({ id: siteLeads.id, payload: siteLeads.payload })
    .from(siteLeads)
    .where(and(gte(siteLeads.receivedAt, since), ne(siteLeads.id, beforeId)));
  return rows.some((row) => {
    const other = (row.payload as { lead?: { phone?: string } } | null)?.lead?.phone;
    return other ? normalizePhone(other) === phone : false;
  });
}

/** Єдиний активний клієнт із цим телефоном; кілька чи жодного: `null`. */
async function clientByPhone(
  db: AnyPgDatabase,
  phone: string,
): Promise<{ id: string; code: string } | null> {
  const rows = await db
    .selectDistinct({ id: clients.id, code: clients.code })
    .from(clientContacts)
    .innerJoin(clients, eq(clients.id, clientContacts.clientId))
    .where(
      and(
        eq(clientContacts.phone, phone),
        isNull(clients.deletedAt),
        eq(clients.isPlaceholder, false),
      ),
    )
    .limit(2);
  return rows.length === 1 ? rows[0]! : null;
}

/** Консультації чернетки не створюють (D153): менеджери ведуть їх окремо. */
export function isConsultation(body: unknown): boolean {
  const parsed = siteLeadSchema.safeParse(body);
  return parsed.success && /консульт/i.test(parsed.data.lead.type ?? "");
}

/**
 * Текст помилки схеми українською (Н11): власні повідомлення схеми лишаємо, англійські технічні
 * тексти zod замінюємо загальним «Некоректний запит.» з назвою поля, щоб розробник сайту знайшов його.
 */
function siteLeadIssueText(
  issue: { code: string; path: PropertyKey[]; message: string } | undefined,
): string {
  if (!issue) return "Некоректний запит.";
  const field = issue.path.map(String).join(".");
  if (field === "lead.phone" && issue.code !== "too_big") return "Вкажіть телефон.";
  if (/[а-яіїєґ]/i.test(issue.message)) return issue.message;
  return field ? `Некоректний запит: поле «${field}».` : "Некоректний запит.";
}

/** Перевірка тіла запиту без бази: схема й телефон. `null`, якщо все гаразд. */
export function validateSiteLead(body: unknown): Extract<SiteLeadResult, { ok: false }> | null {
  const parsed = siteLeadSchema.safeParse(body);
  if (!parsed.success) {
    return { ok: false, status: 400, error: siteLeadIssueText(parsed.error.issues[0]) };
  }
  if (!normalizePhone(parsed.data.lead.phone)) {
    return { ok: false, status: 422, error: "Не вдалося розпізнати телефон." };
  }
  return null;
}

/** Приймає заявку з сайту й створює чернетку. Не кидає помилок введення: повертає результат. */
export async function receiveSiteLead(
  db: AnyPgDatabase,
  body: unknown,
  options: { now?: Date } = {},
): Promise<SiteLeadResult> {
  const parsedBody = siteLeadSchema.safeParse(body);
  if (!parsedBody.success) {
    return { ok: false, status: 400, error: siteLeadIssueText(parsedBody.error.issues[0]) };
  }
  const { lead, message, receivedAt } = parsedBody.data;
  const phone = normalizePhone(lead.phone);
  if (!phone) return { ok: false, status: 422, error: "Не вдалося розпізнати телефон." };

  const now = options.now ?? new Date();
  const received = receivedAt && !Number.isNaN(Date.parse(receivedAt)) ? new Date(receivedAt) : now;
  const key = dedupeKey(phone, received);

  const [existing] = await db.select().from(siteLeads).where(eq(siteLeads.dedupeKey, key));
  if (existing) {
    return existing.orderId
      ? { ok: true, draftId: existing.orderId, duplicate: true }
      : { ok: false, status: 503, error: "Заявку вже приймають, повторіть пізніше." };
  }
  const author = await systemAuthor(db);
  if (!author) return { ok: false, status: 503, error: "У системі немає активного власника." };

  // Запис про заявку й чернетка в одній транзакції: або обоє, або жодного.
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as AnyPgDatabase;
    // Дві однакові заявки одночасно по обидва боки межі: друга чекає першу й бачить її чернетку.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`site_lead:${phone}`}))`);
    const nearby = await sameLeadNearby(txDb, phone, received, lead);
    if (nearby) return { ok: true as const, draftId: nearby.orderId!, duplicate: true };
    const inserted = await tx
      .insert(siteLeads)
      .values({ payload: parsedBody.data, dedupeKey: key, receivedAt: received })
      .onConflictDoNothing()
      .returning({ id: siteLeads.id });
    if (inserted.length === 0) {
      const [again] = await tx.select().from(siteLeads).where(eq(siteLeads.dedupeKey, key));
      return again?.orderId
        ? { ok: true as const, draftId: again.orderId, duplicate: true }
        : {
            ok: false as const,
            status: 503 as const,
            error: "Заявку вже приймають, повторіть пізніше.",
          };
    }

    const locationCode = locationFromText(lead.delivery);
    const [location] = await tx.select().from(locations).where(eq(locations.code, locationCode));
    if (!location)
      return { ok: false as const, status: 503 as const, error: "Локацію не знайдено." };

    const client = await clientByPhone(txDb, phone);
    const repeat = client !== null || (await hadEarlierLead(txDb, phone, inserted[0]!.id));
    const dictionaries = await loadDictionaries(txDb);
    const items = summarizeItems(
      lead.items?.filter((item) => !item.box),
      dictionaries.iceTypes,
      dictionaries.products,
    );
    const boxes = planSiteBoxes(
      lead.items?.filter((item) => item.box) ?? [],
      await loadSiteBoxTypes(txDb),
    );
    items.rest.push(...boxes.unmapped.map(itemText).filter(Boolean));
    const siteTotal = num(lead.total) || null;
    const method = methodFromText(lead.delivery);
    const delivery = lead.delivery?.trim();
    // Кошик сайту шле «місто, адреса» без способу доставки: тоді в чернетці адресу нема куди
    // покласти, і щоб менеджер її не загубив, дописуємо в коментар.
    const hasAddressField = method === "np" || method === "our_delivery";
    // Сирий текст повідомлення лише коли заявка порожня: у ньому є ціни, а коментар замовлення
    // бачить цех.
    const isBare = !lead.comment && !lead.items?.length;
    const notes = [
      lead.type && lead.type.toLowerCase() !== "замовлення" ? `Тип заявки: ${lead.type}.` : null,
      lead.comment?.trim() || null,
      delivery && !hasAddressField && method !== "pickup" ? `Отримання: ${delivery}.` : null,
      items.rest.length > 0 ? `Позиції: ${items.rest.join("; ")}.` : null,
      ...boxes.notes,
      lead.messenger ? `Месенджер: ${lead.messenger}.` : null,
      message && isBare ? `Повідомлення: ${message.slice(0, 500)}` : null,
    ].filter(Boolean);

    const parsed: ParseResult = {
      client: client
        ? { code: client.code, name_guess: lead.name ?? null, confidence: 1 }
        : { code: null, name_guess: lead.name ?? null, confidence: 0 },
      order_date: null,
      kg_sold: items.kg,
      ice_type: items.ice,
      ...(items.extra.length > 0 ? { extra_ice: items.extra } : {}),
      box: { type_code: null, count: null, ownership: null },
      ...(boxes.sales.length > 0 ? { box_sales: boxes.sales } : {}),
      ...(items.products.length > 0 ? { extra_products: items.products } : {}),
      delivery: {
        method,
        city: null,
        np_warehouse_number: null,
        np_kind: method === "np" ? npKindFromText(lead.delivery) : null,
        address: hasAddressField ? (lead.delivery ?? null) : null,
        time_window: null,
        recipient_name: lead.name ?? null,
        recipient_phone: phone,
      },
      payment_hint: null,
      comment: notes.join(" ") || null,
      unclear: [
        "Заявка з сайту: перевірте позиції й клієнта.",
        LOCATION_PENDING_NOTE,
        ...(repeat ? [REPEAT_CONTACT_NOTE] : []),
        ...(items.rest.length > 0
          ? [`Не додано в замовлення, бо такого немає в CRM: ${items.rest.join("; ")}.`]
          : []),
      ],
    };
    const draft = await buildDraft(txDb, parsed, {
      locationId: location.id,
      messageDay: kyivDay(received),
      dictionaries,
      sourceCode: "site",
    });
    // Оренду рахує CRM, як і лід (D268, D363): ціна оренди клієнта чи прайс оренди; ціна із сайту
    // лише тоді, коли в CRM ціни немає.
    const created = await createOrder(
      txDb,
      author,
      {
        ...draft.input,
        ...(boxes.tare.length > 0 ? { boxes: boxes.tare } : {}),
        ...(boxes.rentItems.length > 0
          ? {
              rentBoxes: boxes.rentItems.map((item) => ({
                boxTypeId: item.boxTypeId,
                count: item.qty,
              })),
            }
          : {}),
        // Сайт не взяв застави: і в CRM без неї (D365).
        ...(boxes.rentItems.length > 0 && boxes.deposit === 0 ? { depositPrice: "0" } : {}),
        internalComment: siteMoneyNote(siteTotal),
      },
      {
        rentFallback: Object.fromEntries(
          boxes.rentItems.map((item) => [item.boxTypeId, item.price]),
        ),
        depositFallback: boxes.depositPerBox,
      },
    );
    const [saved] = await tx
      .select({ total: orders.total })
      .from(orders)
      .where(eq(orders.id, created.id));
    const warning = siteTotalWarning(siteTotal, Number(saved!.total));
    const unclear = [
      ...draft.unclear,
      ...(lead.quickOrder && lead.items?.length ? [QUICK_ORDER_NOTE] : []),
      ...(warning ? [warning] : []),
    ];
    await withActor(txDb, author.id, (inner) =>
      inner
        .update(orders)
        .set({
          draftPayload: {
            source: "site",
            unclear,
            isPlaceholder: draft.isPlaceholder,
            npWarehouse: draft.npWarehouse,
            locationPending: true,
            repeat,
            siteLeadId: inserted[0]!.id,
          },
        })
        .where(eq(orders.id, created.id)),
    );
    await tx
      .update(siteLeads)
      .set({ orderId: created.id })
      .where(eq(siteLeads.id, inserted[0]!.id));
    return { ok: true as const, draftId: created.id, duplicate: false };
  });
}
