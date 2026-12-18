import type { Metadata } from "next";
import {
  changeBoxPriceAction,
  changeDefaultPriceAction,
  changeProductPriceAction,
  createProductAction,
  updateProductAction,
} from "@/app/(app)/prices/actions";
import PricesPageContent from "@/components/pricesPage/PricesPageContent";
import { getDb } from "@/db/client";
import { requireUser } from "@/server/auth";
import { getClientFormOptions } from "@/server/client-options";
import { can } from "@/server/permissions";
import { summarizeOrders } from "@/server/orders";
import { listDefaultPrices } from "@/server/prices";
import { listBoxPrices, listProductPrices } from "@/server/product-prices";
import { listProducts } from "@/server/products";
import { addDays, todayIso } from "@/utils/isoDate";

export const metadata: Metadata = { title: "Прайс" };

/** Прайс: ціни за замовчуванням за типами льоду (власник міняє, менеджер і бухгалтер дивляться). */
export default async function PricesPage() {
  const user = await requireUser();
  const db = getDb();
  const today = todayIso();
  const [prices, options, boxPrices, boxRentPrices, boxDepositPrices, productList, sold] =
    await Promise.all([
      listDefaultPrices(db, user),
      getClientFormOptions(db, user),
      listBoxPrices(db, user),
      listBoxPrices(db, user, "box_rent"),
      listBoxPrices(db, user, "box_deposit"),
      listProducts(db, user),
      // Головна темна картка: вид льоду, якого продали найбільше за 30 днів (D344).
      can(user.role, "orders", "read")
        ? summarizeOrders(db, user, { dateFrom: addDays(today, -30), dateTo: today })
        : null,
    ]);
  const productPrices = Object.fromEntries(
    await Promise.all(
      productList
        .filter((product) => product.kind === "other")
        .map(async (product) => [product.code, await listProductPrices(db, user, product.code)]),
    ),
  );

  return (
    <PricesPageContent
      prices={prices}
      iceTypes={options.iceTypes}
      mainIceTypeName={sold?.byIceType[0]?.name ?? null}
      today={today}
      canEdit={can(user.role, "default_prices", "write")}
      action={changeDefaultPriceAction}
      boxTypes={options.boxTypes.filter((type) => !type.isClientOwned && type.kind !== "dewar")}
      boxPrices={boxPrices}
      boxAction={changeBoxPriceAction}
      boxRentPrices={boxRentPrices}
      boxDepositPrices={boxDepositPrices}
      products={productList}
      productPrices={productPrices}
      productAction={changeProductPriceAction}
      createProductAction={createProductAction}
      updateProductAction={updateProductAction}
    />
  );
}
