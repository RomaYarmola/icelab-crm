import { cn } from "@/utils/cn";

/*
  Єдині стилі пунктів меню (D313). Звідси беруть класи нижня панель телефона (bar), будь-який
  список у попапі (popup: меню «Ще», меню користувача, вибір локації, список вибору в полі форми) і
  темна бічна панель комп'ютера (side). Наведення через `hover:` (у Tailwind 4 лише з мишкою).
*/

/**
 * Пункт темної бічної панелі комп'ютера: «таблетка» 44 px, світлий текст. Активний на
 * напівпрозорому світлому тлі з тонкою рамкою, напівжирний.
 */
export const sideItemClassName = (isActive = false) =>
  cn(
    "flex min-h-11 w-full items-center gap-3 rounded-full border pr-2.5 pl-3.5 text-left text-body transition",
    isActive
      ? "border-ice/22 bg-ice/14 font-semibold text-white"
      : "border-transparent font-medium text-ice/78 hover:bg-ice/8 hover:text-white",
  );

/**
 * Число справа в пункті бічної панелі (D342), як у прототипі: «Виробництво 10», «Оплати 137».
 * Світла «таблетка» 24 px на темному тлі.
 */
export const sideCountClassName =
  "ml-auto inline-grid h-6 min-w-6.5 shrink-0 place-items-center rounded-full bg-blue-light/18 px-2 text-small font-bold text-blue-tint";

/**
 * Пункт списку в попапі (меню, список вибору): 44 px, закруглений, при наведенні світле тло.
 * Вибраний (поточна локація, значення поля) на м'якому синьому тлі, напівжирний, з галочкою справа
 * (`NavAction` з `isChecked`). Поточна сторінка в меню (`isActive`) так само.
 */
export const popupItemClassName = (isActive = false) =>
  cn(
    "flex min-h-11 w-full items-center gap-3 rounded-field px-3.5 py-2.5 text-left text-body leading-snug text-navy transition",
    isActive ? "bg-blue-soft font-semibold" : "font-medium hover:bg-ice",
  );

/**
 * Пункт нижньої панелі телефона: значок у «таблетці» над підписом. Активний пункт: таблетка на
 * м'якому синьому тлі, значок синій, підпис темний і напівжирний. Пункти ділять ширину порівну.
 */
export const barItemClassName = (isActive = false) =>
  cn(
    "flex min-w-0 flex-1 flex-col items-center gap-0.75 px-0 pt-1 pb-2 text-nav tracking-[-0.03em] whitespace-nowrap transition active:scale-[98%]",
    isActive ? "font-semibold text-navy" : "text-grey-text",
  );

/** «Таблетка» навколо значка в нижній панелі. */
export const barPillClassName = (isActive = false) =>
  cn(
    "grid h-7.5 w-13 place-items-center rounded-full transition",
    isActive ? "bg-blue-tint text-blue" : "bg-transparent",
  );
