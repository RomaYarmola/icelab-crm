"use client";

import type { ReactNode } from "react";
import { SCREEN_HINTS } from "@/constants/hints";
import type { UserRole } from "@/server/permissions";
import { pluralUk } from "@/utils/plural";
import Avatar, { type AvatarTone } from "../shared/avatar/Avatar";
import SelectableCard from "../shared/cards/SelectableCard";
import Tag from "../shared/chips/Tag";
import BoxIcon from "../shared/icons/BoxIcon";
import ChatIcon from "../shared/icons/ChatIcon";
import LockIcon from "../shared/icons/LockIcon";
import OrdersIcon from "../shared/icons/OrdersIcon";
import PaymentsIcon from "../shared/icons/PaymentsIcon";
import ProductionIcon from "../shared/icons/ProductionIcon";
import { useUrlParam } from "../shared/search/useUrlParam";
import SectionTitle from "../shared/titles/SectionTitle";
import Text from "../shared/texts/Text";

export interface RoleOverview {
  role: UserRole;
  label: string;
  count: number;
  /** Розділи, які роль бачить у меню (з матриці прав). */
  sections: string[];
}

const LOOK: Record<UserRole, { icon: ReactNode; tone: AvatarTone }> = {
  owner: { icon: <LockIcon />, tone: "navy" },
  manager: { icon: <OrdersIcon />, tone: "blue" },
  location_lead: { icon: <BoxIcon />, tone: "green" },
  production: { icon: <ProductionIcon />, tone: "amber" },
  accountant: { icon: <PaymentsIcon />, tone: "grey" },
  driver: { icon: <ChatIcon />, tone: "grey" },
};

/** Скільки розділів видно на картці; решта числом «+3». */
const VISIBLE_SECTIONS = 5;

/**
 * «Ролі й доступ» під списком користувачів (D322, `.roles` у прототипі): що бачить кожна роль і
 * скільки в ній людей. Опис ролі той самий, що в підказці «Що може кожна роль», розділи з матриці
 * прав. Натискання показує людей цієї ролі (той самий фільтр `?role=`, що й «таблетки»), повторне
 * повертає «Усі».
 */
export default function RolesOverview({ roles }: { roles: RoleOverview[] }) {
  const { value, push } = useUrlParam("role");
  const texts = new Map(SCREEN_HINTS.roles.items.map((item) => [item.term, item.text]));
  return (
    <section aria-labelledby="roles-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <SectionTitle id="roles-title">Ролі й доступ</SectionTitle>
        <Text as="span" variant="muted">
          що бачить кожна роль · натисніть, щоб показати людей
        </Text>
      </div>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {roles.map((item) => {
          const isOn = value === item.role;
          const hidden = item.sections.length - VISIBLE_SECTIONS;
          return (
            <li key={item.role} className="flex">
              <SelectableCard
                isSelected={isOn}
                onToggle={() => push(isOn ? "" : item.role)}
                className="gap-3"
              >
                <span className="flex items-center gap-3">
                  <Avatar tone={LOOK[item.role].tone} size="lg">
                    {LOOK[item.role].icon}
                  </Avatar>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-h3 text-navy">{item.label}</span>
                    <Text as="span" variant="muted">
                      {item.count} {pluralUk(item.count, ["людина", "людини", "людей"])}
                    </Text>
                  </span>
                </span>
                <Text as="span">{texts.get(item.label)}</Text>
                <span className="mt-auto flex flex-wrap gap-1.5 border-t border-grey-border pt-3">
                  {item.sections.slice(0, VISIBLE_SECTIONS).map((section) => (
                    <Tag key={section} variant="neutral">
                      {section}
                    </Tag>
                  ))}
                  {hidden > 0 ? <Tag variant="neutral">+{hidden}</Tag> : null}
                </span>
              </SelectableCard>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
