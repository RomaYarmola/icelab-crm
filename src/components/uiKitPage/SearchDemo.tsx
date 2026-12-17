"use client";

import { Suspense, useState } from "react";
import LoadMoreButton from "../shared/buttons/LoadMoreButton";
import FiltersButton from "../shared/search/FiltersButton";
import FilterSelect from "../shared/search/FilterSelect";
import ListToolbar from "../shared/search/ListToolbar";
import SearchField from "../shared/search/SearchField";
import Text from "../shared/texts/Text";

/**
 * Демонстрація пошуку, фільтра й кнопки «Показати ще». Пошук і фільтр пишуть стан в адресу
 * сторінки (`?q=…`, `?demo-status=…`), тож перевірити їх можна, дивлячись на адресу.
 */
export default function SearchDemo() {
  const [isLoading, setIsLoading] = useState(false);

  return (
    <div className="flex max-w-xl flex-col gap-4">
      <Suspense>
        <ListToolbar
          search={<SearchField label="Пошук" placeholder="Код, назва, телефон або контакт" />}
          filters={
            <FiltersButton activeCount={0}>
              <Text variant="muted">Поля фільтрів списку.</Text>
            </FiltersButton>
          }
        />
        <FilterSelect
          paramName="demo-status"
          label="Статус"
          allLabel="Усі статуси"
          options={[
            { value: "active", label: "Активний" },
            { value: "paused", label: "Пауза" },
            { value: "small", label: "Малий 19 л", group: "Тип" },
            { value: "long", label: "Довгий 46 л", group: "Тип" },
          ]}
        />
      </Suspense>
      <Text variant="muted">
        Пошук запускається через 300 мс після останньої літери або за Enter, стан лежить в адресі
        сторінки. На телефоні «Фільтри» значком у полі пошуку (D344); пункти списку можна ділити на
        групи.
      </Text>
      <LoadMoreButton
        isLoading={isLoading}
        onClick={() => {
          setIsLoading(true);
          setTimeout(() => setIsLoading(false), 1200);
        }}
      />
    </div>
  );
}
