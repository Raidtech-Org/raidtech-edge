import { createContext } from "preact";
import { useContext } from "preact/hooks";

export interface Nav {
  current: string;
  go(moduleId: string): void;
  toast(text: string, kind?: "info" | "error"): void;
}

export const NavContext = createContext<Nav>({ current: "home", go() {}, toast() {} });
export const useNav = () => useContext(NavContext);
