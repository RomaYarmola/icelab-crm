import { ReactNode } from "react";
import { setLocationAction } from "@/app/(app)/location-actions";
import { signOutAction } from "@/app/login/actions";
import { ALL_LOCATIONS_LABEL, ALL_LOCATIONS_SHORT_LABEL } from "@/constants/constants";
import { LOCATION_SCOPED_NAV_IDS, NAV_ITEMS } from "@/constants/navigation";
import type { AppUser } from "@/server/guards";
import type { LocationFilter } from "@/server/locations";
import type { NavCounts } from "@/server/nav-counts";
import { roleLabelOf } from "@/server/permissions";
import { getInitial } from "@/utils/initials";
import { accountNavItemsFor, extraNavItemsFor, navItemsFor } from "@/utils/navigation";
import Tag from "../chips/Tag";
import Container from "../container/Container";
import Header from "../header/Header";
import LocationSelect from "../header/LocationSelect";
import BottomNav from "../navigation/BottomNav";
import MoreMenu from "../navigation/MoreMenu";
import MoreSheet from "../navigation/MoreSheet";
import SideNav from "../navigation/SideNav";
import UserMenu from "../navigation/UserMenu";
import OfflineNotification from "../notification/OfflineNotification";

interface AppShellProps {
  user: AppUser;
  /** Вибір локації в шапці (див. `getLocationFilter`). */
  locationFilter: LocationFilter;
  /** Серверна дія збереження вибору локації. За замовчуванням справжня, для перегляду в каталозі своя. */
  setLocation?: typeof setLocationAction;
  /** Числа біля пунктів бічного меню (D342). */
  navCounts?: NavCounts;
  children: ReactNode;
}

/**
 * Оболонка застосунку: шапка, меню за правами ролі й вміст. Телефон (до sm, PWA): нижня панель, її
 * «Ще» відкриває нижнє вікно з рештою розділів, профілем і виходом. Ширший екран (від sm до lg): усі розділи в нижній панелі без
 * «Ще», профіль і вихід у мітці користувача в шапці. Комп'ютер (веб, від lg): бічна панель. Пункти
 * меню беруться з матриці прав, див. utils/navigation.
 */
export default function AppShell({
  user,
  locationFilter,
  setLocation = setLocationAction,
  navCounts,
  children,
}: AppShellProps) {
  const sections = navItemsFor(user, "side");
  const phoneOverflow = extraNavItemsFor(user);
  const accountItems = accountNavItemsFor(user);
  const locationLabel = user.locationName ?? ALL_LOCATIONS_LABEL;
  const roleLabel = roleLabelOf(user);

  const renderMoreMenu = (extraItems: typeof phoneOverflow) => (
    <MoreMenu
      fullName={user.fullName}
      email={user.email}
      roleLabel={roleLabel}
      locationLabel={locationLabel}
      extraItems={extraItems}
      signOutAction={signOutAction}
    />
  );

  return (
    <div className="min-h-dvh bg-ice lg:pl-sidebar">
      <SideNav
        items={[...sections, ...accountItems]}
        userName={user.fullName}
        userDescription={`${roleLabel} · ${locationLabel}`}
        counts={navCounts}
        signOutAction={signOutAction}
      />
      {/* «Ще» й картка клієнта (у Львові, D454) можуть не бути в меню, але мають заголовок у шапці. */}
      <Header
        items={[...sections, ...accountItems, NAV_ITEMS.clients, NAV_ITEMS.more]}
        locationPaths={LOCATION_SCOPED_NAV_IDS.map((id) => NAV_ITEMS[id].href)}
        location={
          // Власник, менеджер і бухгалтер вибирають локацію, решта бачить лише підпис своєї.
          locationFilter.isSelectable ? (
            <LocationSelect
              options={locationFilter.options}
              selectedId={locationFilter.selectedId}
              allLabel={ALL_LOCATIONS_LABEL}
              shortAllLabel={ALL_LOCATIONS_SHORT_LABEL}
              action={setLocation}
            />
          ) : (
            <Tag variant="plain">{locationFilter.label}</Tag>
          )
        }
        userMenu={
          // Від sm усі розділи вже в нижній панелі, тож у меню користувача лише профіль і вихід.
          <UserMenu initial={getInitial(user.fullName)} label={`Профіль: ${user.fullName}`}>
            {renderMoreMenu(accountItems)}
          </UserMenu>
        }
      />
      {/* Кругла кнопка `Fab` висить над нижньою панеллю (верх на 9,25rem): з нею місця знизу більше,
          щоб останню картку списку можна було прокрутити над кнопку (D372). */}
      <main className="pb-[calc(6rem+env(safe-area-inset-bottom))] max-md:has-[[data-fab]]:pb-[calc(10.5rem+env(safe-area-inset-bottom))] lg:pb-12">
        <Container className="pt-1 lg:pt-5">{children}</Container>
      </main>
      <BottomNav
        items={sections}
        phoneOverflowIds={phoneOverflow.map((item) => item.id)}
        moreContent={
          <MoreSheet
            items={[...phoneOverflow, ...accountItems]}
            fullName={user.fullName}
            initial={getInitial(user.fullName)}
            description={`${roleLabel} · ${locationLabel}`}
            signOutAction={signOutAction}
          />
        }
      />
      <OfflineNotification />
    </div>
  );
}
