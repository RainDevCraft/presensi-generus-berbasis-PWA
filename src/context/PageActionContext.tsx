import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export interface PagePrimaryAction {
  label: string;
  shortLabel: string;
  onClick: () => void;
}

interface PageActionContextValue {
  action: PagePrimaryAction | null;
  isTriggerHidden: boolean;
  setScrollRoot: (el: HTMLElement | null) => void;
  setTriggerElement: (el: HTMLElement | null) => void;
  setPageAction: (next: PagePrimaryAction | null) => void;
  scrollToTop: () => void;
}

const PageActionContext = createContext<PageActionContextValue | null>(null);

export const PageActionProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [action, setAction] = useState<PagePrimaryAction | null>(null);
  const [scrollRoot, setScrollRoot] = useState<HTMLElement | null>(null);
  const [triggerEl, setTriggerEl] = useState<HTMLElement | null>(null);
  const [isTriggerHidden, setIsTriggerHidden] = useState(false);

  useEffect(() => {
    if (!action || !triggerEl || !scrollRoot) {
      setIsTriggerHidden(false);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setIsTriggerHidden(!entry.isIntersecting);
      },
      {
        root: scrollRoot,
        threshold: 0,
      },
    );

    observer.observe(triggerEl);
    return () => {
      observer.disconnect();
    };
  }, [action, triggerEl, scrollRoot]);

  const setPageAction = useCallback((next: PagePrimaryAction | null) => {
    setAction((prev) => {
      if (
        prev === next ||
        (prev &&
          next &&
          prev.label === next.label &&
          prev.shortLabel === next.shortLabel &&
          prev.onClick === next.onClick)
      ) {
        return prev;
      }
      return next;
    });
    if (!next) {
      setIsTriggerHidden(false);
    }
  }, []);

  const scrollToTop = useCallback(() => {
    scrollRoot?.scrollTo({top: 0, behavior: 'smooth'});
  }, [scrollRoot]);

  const value = useMemo(
    () => ({
      action,
      isTriggerHidden,
      setScrollRoot,
      setTriggerElement: setTriggerEl,
      setPageAction,
      scrollToTop,
    }),
    [action, isTriggerHidden, setPageAction, scrollToTop],
  );

  return <PageActionContext.Provider value={value}>{children}</PageActionContext.Provider>;
};

export function usePageActionContext() {
  return useContext(PageActionContext);
}

/**
 * Registers a primary action button on the current page so that when the user
 * scrolls past the top button, mobile displays a compact button in the navbar
 * and desktop displays a floating action button in the bottom-right corner.
 */
export function useRegisterPageAction(
  config: PagePrimaryAction | null,
  triggerEl: HTMLElement | null,
) {
  const ctx = usePageActionContext();
  const label = config?.label;
  const shortLabel = config?.shortLabel;
  const onClickRef = useRef(config?.onClick);
  onClickRef.current = config?.onClick;

  const stableOnClick = useCallback(() => {
    onClickRef.current?.();
  }, []);

  const setPageAction = ctx?.setPageAction;
  const setTriggerElement = ctx?.setTriggerElement;
  const isActive = Boolean(label && shortLabel && config?.onClick);

  useEffect(() => {
    if (!setPageAction || !setTriggerElement) return;
    if (isActive && label && shortLabel) {
      setPageAction({label, shortLabel, onClick: stableOnClick});
      setTriggerElement(triggerEl);
    } else {
      setPageAction(null);
      setTriggerElement(null);
    }
    return () => {
      setPageAction(null);
      setTriggerElement(null);
    };
  }, [isActive, label, shortLabel, stableOnClick, triggerEl, setPageAction, setTriggerElement]);

  return {
    scrollToTop: ctx?.scrollToTop ?? (() => undefined),
  };
}
