"use client";

import { useState } from "react";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import Modal from "../shared/modal/Modal";
import Text from "../shared/texts/Text";
import { showToast } from "../shared/toast/toastStore";

/** Модальне вікно й повідомлення внизу екрана в дії. */
export default function OverlaysDemo() {
  const [openSize, setOpenSize] = useState<"md" | "wide" | null>(null);

  return (
    <div className="flex max-w-sm flex-col gap-3">
      <MainButton variant="outline" onClick={() => setOpenSize("md")}>
        Відкрити вікно
      </MainButton>
      <MainButton variant="outline" onClick={() => setOpenSize("wide")}>
        Відкрити широке вікно
      </MainButton>
      <MainButton variant="outline" onClick={() => showToast("Зміни збережено.")}>
        Показати повідомлення (toast)
      </MainButton>
      <Modal
        isOpen={openSize !== null}
        onClose={() => setOpenSize(null)}
        size={openSize ?? "md"}
        title="Новий контакт"
        subtitle="Кафе «Вогник» · АА15"
        footer={
          <>
            <MainButton variant="outline" fullWidth={false} onClick={() => setOpenSize(null)}>
              Скасувати
            </MainButton>
            <MainButton
              fullWidth={false}
              onClick={() => {
                setOpenSize(null);
                showToast("Контакт додано.");
              }}
            >
              Зберегти
            </MainButton>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Text variant="muted">
            На телефоні вікно виїжджає знизу, від md стоїть по центру. Esc, хрестик або клік по
            затемненню закривають його.
          </Text>
          <CustomizedInput name="demoName" label="Ім'я" placeholder="Олена" />
          <CustomizedInput name="demoPhone" label="Телефон" placeholder="+38 0__ ___ __ __" />
        </div>
      </Modal>
    </div>
  );
}
