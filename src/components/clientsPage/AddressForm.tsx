"use client";

import { useActionState, useCallback, useState } from "react";
import { ADDRESS_KIND_LABELS, type AddressKindValue } from "@/constants/clients";
import { INITIAL_FORM_STATE } from "@/utils/formState";
import MainButton from "../shared/buttons/MainButton";
import Checkbox from "../shared/customizedInput/Checkbox";
import CustomizedInput from "../shared/customizedInput/CustomizedInput";
import CustomizedSelect from "../shared/customizedSelect/CustomizedSelect";
import Form from "../shared/form/Form";
import FormMessage from "../shared/form/FormMessage";
import type { FormAction, NpPickerActions } from "./clientActions";
import NpPlaceFields from "./NpPlaceFields";
import NpStreetFields from "./NpStreetFields";
import PhoneField from "../shared/customizedInput/PhoneField";

export interface AddressFormDefaults {
  kind: AddressKindValue;
  label: string;
  cityText: string;
  addressText: string;
  recipientName: string;
  recipientPhone: string;
  recipientCompany: string;
  recipientEdrpou: string;
  npCityRef: string;
  npWarehouseRef: string;
  npWarehouseNumber: string;
  npStreetRef: string;
  npStreetName: string;
  building: string;
  flat: string;
  timeWindow: string;
  isDefault: boolean;
}

interface AddressFormProps {
  mode: "add" | "edit";
  clientId?: string;
  addressId?: string;
  defaults: AddressFormDefaults;
  action: FormAction;
  submitLabel: string;
  /** Пошук міст і відділень у довіднику Нової Пошти (підказки). */
  np?: NpPickerActions;
}

/** Види адрес (Роман, 20.11.2026): Нова Пошта (відділення чи кур'єр) і власна доставка; «Автобус» лишається для наявних. */
const SELECTABLE_KINDS: readonly string[] = ["np_warehouse", "np_address", "delivery"];

/**
 * Форма адреси: вид (доставка, склад чи адреса Нової Пошти, автобус), місто, адреса, отримувач.
 * Номер відділення з'являється лише для складу Нової Пошти. Адреса за замовчуванням одна.
 * Реквізити Нової Пошти тут лише текст: зіставлення з довідниками робить блок B10.
 */
export default function AddressForm({
  mode,
  clientId,
  addressId,
  defaults,
  action,
  submitLabel,
  np,
}: AddressFormProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_FORM_STATE);
  const values = { ...defaults, ...state.values };
  const [kind, setKind] = useState<string>(values.kind);
  const isNp = kind === "np_warehouse" || kind === "np_address";
  const withPicker = isNp && np !== undefined;
  // Вибір з довідника повний: без нього адресу Нової Пошти не зберегти.
  const [placeComplete, setPlaceComplete] = useState(false);
  // Кур'єр (D249): вулиця з довідника й будинок; вулицю шукаємо в місті, обраному вище.
  const withStreet = withPicker && kind === "np_address";
  const [streetComplete, setStreetComplete] = useState(false);
  const [cityRef, setCityRef] = useState(values.npCityRef);
  const onSelect = useCallback(
    (selection: { cityRef: string }) => setCityRef(selection.cityRef),
    [],
  );

  return (
    <Form action={formAction}>
      {mode === "add" ? <input type="hidden" name="clientId" value={clientId} /> : null}
      {mode === "edit" ? <input type="hidden" name="id" value={addressId} /> : null}
      <CustomizedInput
        name="label"
        label="Назва адреси"
        autoComplete="off"
        defaultValue={values.label}
        hint="Обов'язково: наприклад, «Склад» чи «Офіс». Так адреса буде видна в замовленні."
      />
      <CustomizedSelect
        name="kind"
        label="Вид адреси"
        options={Object.entries(ADDRESS_KIND_LABELS)
          .filter(([value]) => SELECTABLE_KINDS.includes(value) || value === defaults.kind)
          .map(([value, label]) => ({ value, label }))}
        value={kind}
        onChange={(event) => setKind(event.target.value)}
      />
      {withPicker ? (
        <NpPlaceFields
          key={kind}
          withWarehouse={kind === "np_warehouse"}
          defaults={{
            cityText: values.cityText,
            cityRef: values.npCityRef,
            warehouseNumber: values.npWarehouseNumber,
            warehouseRef: values.npWarehouseRef,
          }}
          actions={np}
          onComplete={setPlaceComplete}
          onSelect={onSelect}
        />
      ) : (
        <CustomizedInput
          name="cityText"
          label="Місто"
          autoComplete="off"
          defaultValue={values.cityText}
        />
      )}
      {withStreet ? (
        <NpStreetFields
          key={cityRef}
          cityRef={cityRef}
          defaults={
            cityRef === values.npCityRef
              ? {
                  streetRef: values.npStreetRef,
                  streetName: values.npStreetName,
                  building: values.building,
                  flat: values.flat,
                }
              : { streetRef: "", streetName: "", building: "", flat: "" }
          }
          searchStreets={np!.searchStreets}
          onComplete={setStreetComplete}
        />
      ) : null}
      {kind !== "np_warehouse" && !withStreet ? (
        <CustomizedInput
          name="addressText"
          label="Адреса"
          as="textarea"
          defaultValue={values.addressText}
          hint={isNp ? "Обов'язково: вулиця й будинок для кур'єра." : "Вулиця, будинок, орієнтири."}
          required={isNp}
        />
      ) : null}
      {kind === "np_warehouse" && !withPicker ? (
        <CustomizedInput
          name="npWarehouseNumber"
          label="Номер відділення"
          inputMode="numeric"
          autoComplete="off"
          defaultValue={values.npWarehouseNumber}
        />
      ) : null}
      <CustomizedInput
        name="recipientName"
        label="Отримувач"
        autoComplete="off"
        defaultValue={values.recipientName}
        hint={isNp ? "Обов'язково: ПІБ, хто забирає посилку." : "Необов'язково: хто забирає."}
        required={isNp}
      />
      <PhoneField
        name="recipientPhone"
        label="Телефон отримувача"
        defaultValue={values.recipientPhone}
        hint={isNp ? "Обов'язково." : "Необов'язково."}
        required={isNp}
      />
      <CustomizedInput
        name="recipientCompany"
        label="Отримувач — юридична особа"
        autoComplete="off"
        defaultValue={values.recipientCompany}
        hint="Необов'язково: назва фірми чи філії, якщо посилка їде на юрособу."
      />
      <CustomizedInput
        name="recipientEdrpou"
        label="ЄДРПОУ отримувача"
        inputMode="numeric"
        autoComplete="off"
        defaultValue={values.recipientEdrpou}
        hint="Необов'язково: 8 цифр ЄДРПОУ чи 10 цифр ІПН. Нова Пошта створить накладну на організацію."
      />
      {!isNp ? (
        <CustomizedInput
          name="timeWindow"
          label="Вікно доставки"
          autoComplete="off"
          defaultValue={values.timeWindow}
          hint="Необов'язково: наприклад, 10:00-14:00."
        />
      ) : null}
      <Checkbox
        name="isDefault"
        label="Адреса за замовчуванням"
        defaultChecked={defaults.isDefault}
        hint="Підставляється в нове замовлення."
      />
      <FormMessage state={state} />
      <MainButton
        type="submit"
        isLoading={isPending}
        loadingText="Зберігаємо…"
        disabled={withPicker && (!placeComplete || (withStreet && !streetComplete))}
      >
        {submitLabel}
      </MainButton>
    </Form>
  );
}
