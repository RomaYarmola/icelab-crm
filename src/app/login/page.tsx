import type { Metadata } from "next";
import ClearScanData from "@/components/loginPage/ClearScanData";
import LoginForm from "@/components/loginPage/LoginForm";
import LoginHero from "@/components/loginPage/LoginHero";
import LoginPhotoPanel from "@/components/loginPage/LoginPhotoPanel";
import { messageForReason } from "@/server/sign-in";

export const metadata: Metadata = { title: "Вхід" };

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const { reason } = await searchParams;
  const initialMessage = messageForReason(Array.isArray(reason) ? reason[0] : reason);

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-ice xl:grid-cols-[minmax(28.75rem,1.15fr)_minmax(30rem,1fr)]">
      <LoginPhotoPanel />
      <main className="flex flex-col items-center px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-7 sm:justify-center xl:px-5 xl:py-8">
        <ClearScanData />
        <div className="flex w-full max-w-115 flex-col gap-3 xl:max-w-105">
          <LoginHero />
          <div className="rounded-panel border border-grey-border bg-white px-6 pt-7 pb-6 shadow-panel xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none">
            <h1 className="text-display text-navy">Вхід у CRM</h1>
            <p className="mt-1.5 text-lead text-grey-text xl:mt-2.5">
              Увійдіть під своїм робочим e-mail
            </p>
            <div className="mt-6 xl:mt-8">
              <LoginForm initialMessage={initialMessage} />
            </div>
          </div>
          <p className="px-2 text-center text-caption text-grey-muted xl:mt-4 xl:border-t xl:border-grey-border xl:px-0 xl:pt-5 xl:text-left">
            Немає доступу? Зверніться до власника: самостійної реєстрації немає.
          </p>
        </div>
      </main>
    </div>
  );
}
