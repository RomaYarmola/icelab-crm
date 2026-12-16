import Image from "next/image";
import FlakeIcon from "../shared/icons/FlakeIcon";

/**
 * Банер над формою входу на телефоні й планшеті (до xl, D315): синій градієнт з плямою світла,
 * білий логотип, назва й міста, велика сніжинка в куті.
 */
export default function LoginHero() {
  return (
    <div className="relative isolate flex flex-col justify-between gap-9 overflow-hidden rounded-panel bg-gradient-hero px-6 py-5.5 text-white xl:hidden">
      <span
        aria-hidden="true"
        className="absolute -top-47.5 -right-42.5 -z-10 size-105 rounded-full bg-glow-card"
      />
      <FlakeIcon className="absolute -right-5.5 -bottom-7.5 -z-10 size-37.5 text-blue-light/16" />
      <Image
        src="/images/logo/white-logo.svg"
        alt="IceLab"
        width={72}
        height={36}
        priority
        className="h-9 w-auto self-start"
      />
      <p className="flex flex-col">
        <span className="text-h3 font-bold">IceLab CRM</span>
        <span className="text-small text-ice/80">Київ · Львів</span>
      </p>
    </div>
  );
}
