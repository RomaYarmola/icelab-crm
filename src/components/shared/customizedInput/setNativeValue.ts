/**
 * Записати значення в поле так, ніби його ввели: React бачить подію `input` і викликає `onChange`,
 * а форма без `value` (з `defaultValue`) теж отримує нове значення. Для «−/+» і календаря.
 */
export function setNativeValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
