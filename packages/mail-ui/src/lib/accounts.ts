import { useQuery } from "@tanstack/react-query";
import { useMailClient } from "./context.js";

/** Podłączone skrzynki zalogowanej osoby; ta sama pamięć dla poczty i „Ustawień”. */
export function useAccounts() {
  const { client } = useMailClient();
  return useQuery({ queryKey: ["accounts"], queryFn: () => client.accounts.list() });
}
