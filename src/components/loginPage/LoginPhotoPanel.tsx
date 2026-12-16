import Image from "next/image";
import { cn } from "@/utils/cn";

/** Кадри банера входу: фото виробництва IceLab з підписами. */
const SLIDES = [
  {
    src: "/images/login/shipment.webp",
    caption: "Відвантаження клієнту",
    position: "object-[50%_40%]",
  },
  {
    src: "/images/login/pellets.webp",
    caption: "Гранули в термобоксі",
    position: "object-[50%_58%]",
  },
] as const;

/**
 * Ліва половина екрана входу на комп'ютері (від xl, D315): фото виробництва змінюють одне одне,
 * поверх затемнення, логотип, назва й опис CRM, підпис кадру зі смужками прогресу. Лише оздоба,
 * тож прихована від екранних читалок. Без руху (reduced motion) показується перший кадр.
 */
export default function LoginPhotoPanel() {
  return (
    <aside
      aria-hidden="true"
      className="relative isolate m-4 hidden flex-col justify-between overflow-hidden rounded-hero bg-navy p-10 text-white xl:flex 2xl:p-12"
    >
      {SLIDES.map((slide, index) => (
        <Image
          key={slide.src}
          src={slide.src}
          alt=""
          fill
          sizes="55vw"
          className={cn(
            "-z-20 object-cover",
            slide.position,
            "motion-safe:animate-login-photo",
            index === 1 && "motion-safe:animation-delay-half motion-reduce:hidden",
          )}
        />
      ))}
      <span className="absolute inset-0 -z-10 bg-gradient-photo-shade" />

      <Image
        src="/images/logo/white-logo.svg"
        alt=""
        width={88}
        height={44}
        className="h-11 w-auto self-start"
      />

      <div className="flex flex-col">
        <p className="text-promo">IceLab CRM</p>
        <p className="mt-3.5 max-w-[44ch] text-lead text-pretty text-ice/86">
          Замовлення, виробництво, оплати й накладні Нової Пошти для команди в Києві та Львові
        </p>
        <div className="mt-8 flex items-center justify-between gap-4 border-t border-ice/20 pt-5">
          <div className="relative h-5 min-w-0 flex-1">
            {SLIDES.map((slide, index) => (
              <span
                key={slide.caption}
                className={cn(
                  "absolute top-0 left-0 text-body font-semibold whitespace-nowrap text-ice/90",
                  "motion-safe:animate-login-caption",
                  index === 1 && "motion-safe:animation-delay-half motion-reduce:hidden",
                )}
              >
                {slide.caption}
              </span>
            ))}
          </div>
          <div className="flex shrink-0 gap-1.5">
            {SLIDES.map((slide, index) => (
              <span
                key={slide.src}
                className="relative h-0.75 w-8 overflow-hidden rounded-full bg-ice/28"
              >
                <span
                  className={cn(
                    "absolute inset-0 origin-left bg-white",
                    "motion-safe:animate-login-progress",
                    index === 1 ? "motion-safe:animation-delay-half motion-reduce:scale-x-0" : "",
                  )}
                />
              </span>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
