"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { runNpSyncLoop } from "@/utils/npSyncLoop";
import MainButton from "../shared/buttons/MainButton";
import RefreshIcon from "../shared/icons/RefreshIcon";
import Notification from "../shared/notification/Notification";
import type { NpActions } from "./npTypes";

interface DirectorySyncProps {
  sync: NpActions["sync"];
}

/**
 * «Оновити зараз»: викликає крок оновлення довідників знову й знову, поки він не повідомить «готово»,
 * і показує, на якій сторінці зараз (кожен крок вкладається в ліміт часу функції, D125). Паузи при
 * обмеженні запитів чекає браузер (D284).
 */
export default function DirectorySync({ sync }: DirectorySyncProps) {
  const router = useRouter();
  const [isRunning, startRun] = useTransition();
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  // Пішли з екрана: не продовжуємо у фоні, інакше повторне натискання дасть два прогони разом.
  const isGone = useRef(false);

  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
    };
  }, []);

  function run() {
    setMessage(null);
    startRun(async () => {
      await runNpSyncLoop({
        step: sync,
        report: setMessage,
        wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        isCancelled: () => isGone.current,
      });
      if (!isGone.current) router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {message ? (
        <Notification variant={message.ok ? "info" : "error"}>{message.text}</Notification>
      ) : null}
      <MainButton
        variant="outline"
        onClick={run}
        icon={<RefreshIcon className="size-5" />}
        isLoading={isRunning}
        loadingText="Оновлюємо…"
      >
        Оновити
      </MainButton>
    </div>
  );
}
