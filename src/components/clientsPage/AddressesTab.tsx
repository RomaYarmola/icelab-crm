import { ADDRESS_KIND_LABELS } from "@/constants/clients";
import type { AddressView } from "@/server/client-views";
import Card from "../shared/cards/Card";
import Tag from "../shared/chips/Tag";
import Disclosure from "../shared/disclosure/Disclosure";
import EmptyState from "../shared/emptyState/EmptyState";
import Text from "../shared/texts/Text";
import SubTitle from "../shared/titles/SubTitle";
import AddressForm from "./AddressForm";
import type { ClientCardActions } from "./clientActions";
import DeleteRecordForm from "./DeleteRecordForm";
import NpAddressPicker from "./NpAddressPicker";

interface AddressesTabProps {
  clientId: string;
  addresses: AddressView[];
  actions: ClientCardActions;
  canEdit: boolean;
}

const isNp = (kind: string) => kind === "np_warehouse" || kind === "np_address";

/** Вкладка «Адреси»: доставка, склад чи адреса Нової Пошти, автобус; одна за замовчуванням. */
export default function AddressesTab({ clientId, addresses, actions, canEdit }: AddressesTabProps) {
  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <Disclosure key={addresses.length} summary="Додати адресу">
          <AddressForm
            mode="add"
            clientId={clientId}
            defaults={{
              kind: "np_warehouse",
              label: "",
              cityText: "",
              addressText: "",
              recipientName: "",
              recipientPhone: "",
              recipientCompany: "",
              recipientEdrpou: "",
              npCityRef: "",
              npWarehouseRef: "",
              npWarehouseNumber: "",
              npStreetRef: "",
              npStreetName: "",
              building: "",
              flat: "",
              timeWindow: "",
              isDefault: addresses.length === 0,
            }}
            action={actions.addAddress}
            np={actions.np}
            submitLabel="Додати адресу"
          />
        </Disclosure>
      ) : null}

      {addresses.length === 0 ? (
        <EmptyState title="Адрес ще немає" description="Додайте адресу доставки чи відділення." />
      ) : (
        <ul className="flex flex-col gap-3">
          {addresses.map((address) => (
            <Card as="li" key={address.id} className="flex flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <SubTitle className="min-w-0 break-words">
                  {address.label || ADDRESS_KIND_LABELS[address.kind]}
                </SubTitle>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  {isNp(address.kind) ? (
                    <Tag>{address.isResolved ? "Зіставлено" : "Потребує уточнення"}</Tag>
                  ) : null}
                  {address.isDefault ? <Tag>За замовчуванням</Tag> : null}
                </div>
              </div>
              {address.label ? (
                <Text variant="muted">{ADDRESS_KIND_LABELS[address.kind]}</Text>
              ) : null}
              {address.cityText || address.addressText ? (
                <Text className="break-words whitespace-pre-line">
                  {[address.cityText, address.addressText].filter(Boolean).join(", ")}
                </Text>
              ) : null}
              {address.npWarehouseNumber ? (
                <Text variant="muted">Відділення № {address.npWarehouseNumber}</Text>
              ) : null}
              {address.recipientName ? (
                <Text variant="muted">Отримувач: {address.recipientName}</Text>
              ) : null}
              {address.recipientPhone ? (
                <Text variant="muted">Телефон отримувача: {address.recipientPhone}</Text>
              ) : null}
              {address.recipientCompany || address.recipientEdrpou ? (
                <Text variant="muted">
                  Юрособа-отримувач:{" "}
                  {[
                    address.recipientCompany,
                    address.recipientEdrpou ? `ЄДРПОУ ${address.recipientEdrpou}` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
              ) : null}
              {address.timeWindow ? (
                <Text variant="muted">Вікно доставки: {address.timeWindow}</Text>
              ) : null}
              {canEdit && actions.np && isNp(address.kind) ? (
                <Disclosure
                  key={`np-${address.id}-${address.isResolved}`}
                  summary={
                    address.isResolved
                      ? address.kind === "np_address"
                        ? "Змінити вулицю й будинок"
                        : "Змінити відділення Нової Пошти"
                      : "Підібрати в довіднику Нової Пошти"
                  }
                  defaultOpen={!address.isResolved}
                >
                  <NpAddressPicker
                    addressId={address.id}
                    kind={address.kind as "np_warehouse" | "np_address"}
                    actions={actions.np}
                  />
                </Disclosure>
              ) : null}
              {canEdit ? (
                <div className="flex flex-col gap-1 border-t border-grey-border pt-2">
                  <Disclosure
                    key={`${address.kind}-${address.label}-${address.cityText}-${address.addressText}-${address.recipientName}-${address.npWarehouseNumber}-${address.npStreetRef}-${address.building}-${address.flat}-${address.timeWindow}-${address.isDefault}`}
                    variant="plain"
                    summary="Змінити"
                  >
                    <AddressForm
                      mode="edit"
                      addressId={address.id}
                      defaults={{
                        kind: address.kind,
                        label: address.label ?? "",
                        cityText: address.cityText ?? "",
                        addressText: address.addressText ?? "",
                        recipientName: address.recipientName ?? "",
                        recipientPhone: address.recipientPhone ?? "",
                        recipientCompany: address.recipientCompany ?? "",
                        recipientEdrpou: address.recipientEdrpou ?? "",
                        npCityRef: address.npCityRef ?? "",
                        npWarehouseRef: address.npWarehouseRef ?? "",
                        npWarehouseNumber: address.npWarehouseNumber ?? "",
                        npStreetRef: address.npStreetRef ?? "",
                        npStreetName: address.npStreetName ?? "",
                        building: address.building ?? "",
                        flat: address.flat ?? "",
                        timeWindow: address.timeWindow ?? "",
                        isDefault: address.isDefault,
                      }}
                      action={actions.updateAddress}
                      np={actions.np}
                      submitLabel="Зберегти адресу"
                    />
                  </Disclosure>
                  <DeleteRecordForm
                    action={actions.deleteAddress}
                    id={address.id}
                    summary="Видалити адресу"
                    warning="Адреса зникне з картки, а в уже створених замовленнях лишиться. Це не можна скасувати."
                  />
                </div>
              ) : null}
            </Card>
          ))}
        </ul>
      )}
    </div>
  );
}
