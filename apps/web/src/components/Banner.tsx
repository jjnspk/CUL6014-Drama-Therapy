import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface BannerState {
  msg: string;
  err: boolean;
}
const Ctx = createContext<(msg: string, err?: boolean) => void>(() => {});

export function BannerProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BannerState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = useCallback((msg: string, err = false) => {
    setState({ msg, err });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div aria-live="polite">
        {state ? (
          <div className={`banner${state.err ? " err" : ""}`} role="status">
            {state.msg}
          </div>
        ) : null}
      </div>
    </Ctx.Provider>
  );
}

export const useBanner = () => useContext(Ctx);
