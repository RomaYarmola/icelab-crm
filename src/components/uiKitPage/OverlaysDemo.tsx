"use client";

import { useState } from "react";
import MainButton from "../shared/buttons/MainButton";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import DetailList from "../shared/detailList/DetailList";
import Modal from "../shared/modal/Modal";
import ModalButton from "../shared/modal/ModalButton";
import FilterSelect from "../shared/search/FilterSelect";
import FiltersButton from "../shared/search/FiltersButton";
import Text from "../shared/texts/Text";
import { showToast } from "../shared/toast/toastStore";

/** Модальне вікно, кнопка з вікном, бічна панель, фільтри й повідомлення внизу екрана в дії. */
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
      {/* Кнопка, що відкриває вікно (D320): так у CRM нова ціна, прийом готівки, сторно тощо. */}
      <ModalButton label="Кнопка з вікном" title="Нова ціна: Лід 16 мм">
        <Text>Вміст будується лише у відкритому вікні, успіх форми закриває вікно.</Text>
      </ModalButton>
      <ModalButton label="Бічна панель" title="Зміна: Замовлення № 3472" variant="side">
        <DetailList
          items={[
            { label: "Статус", value: "Чернетка → Підтверджено" },
            { label: "Кг", value: "40 → 60" },
          ]}
        />
      </ModalButton>
      <FiltersButton activeCount={1}>
        <FilterSelect
          paramName="demo"
          label="Статус"
          allLabel="Усі статуси"
          options={[{ value: "new", label: "Нове" }]}
        />
      </FiltersButton>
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
