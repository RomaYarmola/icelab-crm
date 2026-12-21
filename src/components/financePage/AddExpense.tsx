"use client";

import { type ComponentProps, useState } from "react";
import Fab from "../shared/buttons/Fab";
import MainButton from "../shared/buttons/MainButton";
import PageActions from "../shared/header/PageActions";
import PlusIcon from "../shared/icons/PlusIcon";
import Modal from "../shared/modal/Modal";
import { ModalCloseContext } from "../shared/modal/modalContext";
import ExpenseForm from "./ExpenseForm";

const LABEL = "Додати витрату";

/**
 * Головна дія «Змінних витрат» (D373), як нове замовлення: кнопка в шапці, на телефоні кругла «+».
 * Обидві відкривають те саме вікно.
 */
export default function AddExpense(props: Omit<ComponentProps<typeof ExpenseForm>, "entry">) {
  const [isOpen, setIsOpen] = useState(false);
  const open = () => setIsOpen(true);
  const close = () => setIsOpen(false);
  return (
    <>
      <PageActions>
        <MainButton
          fullWidth={false}
          icon={<PlusIcon className="size-5" />}
          className="order-last hidden md:inline-flex"
          aria-haspopup="dialog"
          onClick={open}
        >
          {LABEL}
        </MainButton>
      </PageActions>
      <Fab onClick={open} label={LABEL} />
      <Modal isOpen={isOpen} onClose={close} title="Нова витрата">
        {isOpen ? (
          <ModalCloseContext.Provider value={close}>
            <ExpenseForm {...props} />
          </ModalCloseContext.Provider>
        ) : null}
      </Modal>
    </>
  );
}
