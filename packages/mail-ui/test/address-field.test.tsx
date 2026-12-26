/** Pole odbiorców: podpowiedzi, osobne adresy, błędny adres i obsługa samą klawiaturą. */
import type { Contact } from "@aven/contracts";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddressField } from "../src/components/AddressField.js";

const contacts: Contact[] = [
  { name: "Ewa Księgowa", address: "ewa@biuro.test" },
  { name: "Ewelina Nowak", address: "ewelina@acme.test" },
  { name: null, address: "zamowienia@dostawca.test" },
];

const onChange = vi.fn<(value: string) => void>();
const value = () => onChange.mock.calls.at(-1)?.[0];
const input = () => screen.getByRole("combobox", { name: "Do" });
const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
const press = (key: string, options = {}) => fireEvent.keyDown(document.activeElement!, { key, ...options });
const addresses = () => screen.queryAllByRole("listitem").map((item) => item.textContent);

function open(defaultValue = "") {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  const onEscape = vi.fn();
  document.addEventListener("keydown", (event) => event.key === "Escape" && onEscape(), { capture: true });
  render(
    <form onSubmit={onSubmit}>
      <AddressField label="Do" defaultValue={defaultValue} onChange={onChange} contacts={contacts} />
      <button type="submit">Wyślij</button>
    </form>,
  );
  input().focus();
  return { onSubmit, onEscape };
}

beforeEach(() => onChange.mockClear());

describe("pole odbiorców", () => {
  it("podpowiada osoby i wstawia wybraną strzałkami, a Escape zamyka tylko listę", () => {
    const { onEscape } = open();
    type("ew");
    expect(screen.getAllByRole("option").map((option) => option.getAttribute("aria-label"))).toEqual([
      "Ewa Księgowa, ewa@biuro.test",
      "Ewelina Nowak, ewelina@acme.test",
    ]);
    press("ArrowDown");
    press("Enter");
    expect(value()).toBe("Ewelina Nowak <ewelina@acme.test>");
    expect(addresses()).toEqual(["Ewelina Nowak"]);
    expect(input()).toHaveValue("");

    type("ew");
    press("Escape");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    press("Escape");
    expect(onEscape).toHaveBeenCalledOnce();

    type("ewa");
    fireEvent.click(screen.getByRole("option"));
    expect(addresses()).toEqual(["Ewelina Nowak", "Ewa Księgowa"]);
  });

  it("kończy adres po przecinku, Enterze i wyjściu z pola, a błędny oznacza i pozwala poprawić", () => {
    const { onSubmit } = open("Anna <anna@acme.test>");
    type("jan@acme.test,");
    type("piotr@acme.test");
    press("Enter");
    type("marek@");
    fireEvent.blur(input());
    expect(addresses()).toEqual(["Anna", "jan@acme.test", "piotr@acme.test", "marek@"]);
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Popraw niepoprawny adres marek@" }));
    expect(input()).toHaveValue("marek@");
    type("marek@acme.test;");
    expect(value()).toBe("Anna <anna@acme.test>, jan@acme.test, piotr@acme.test, marek@acme.test");
  });

  it("rozdziela wklejoną listę i usuwa adresy klawiaturą", () => {
    open();
    fireEvent.paste(input(), {
      clipboardData: { getData: () => "Anna <anna@acme.test>\njan@acme.test\nanna@acme.test" },
    });
    expect(addresses()).toEqual(["Anna", "jan@acme.test"]);
    press("ArrowLeft");
    press("ArrowLeft");
    expect(screen.getByRole("button", { name: "Usuń adres Anna" })).toHaveFocus();
    press("Delete");
    expect(input()).toHaveFocus();
    press("Backspace");
    expect(addresses()).toEqual([]);
    expect(value()).toBe("");
  });
});
