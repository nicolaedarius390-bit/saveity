import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { accounts, UNAUTHORIZED_EVENT, type Me } from "./api";

interface AuthCtx {
  /** undefined = se încarcă; null = nelogat */
  me: Me | null | undefined;
  setMe: (me: Me | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthCtx>({ me: undefined, setMe: () => {}, refresh: async () => {}, logout: async () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>();

  const refresh = useCallback(async () => {
    try {
      setMe(await accounts.me());
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // orice 401 din aplicație (sesiune expirată, delogat din alt tab) trimite la logare
    const onUnauthorized = () => setMe(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    // la întoarcerea în tab: contul poate fi schimbat din alt tab (email confirmat, delogare, rol nou)
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const logout = useCallback(async () => {
    await accounts.logout().catch(() => {});
    setMe(null);
  }, []);

  return <Ctx.Provider value={{ me, setMe, refresh, logout }}>{children}</Ctx.Provider>;
}

/** Rolul minim: artist < membru < administrator < proprietar. */
const RANK = { artist: 0, member: 1, admin: 2, owner: 3 } as const;
export function hasRole(me: Me | null | undefined, min: keyof typeof RANK): boolean {
  return !!me?.org && RANK[me.org.role] >= RANK[min];
}
