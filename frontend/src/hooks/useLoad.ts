import { useCallback, useEffect, useRef, useState } from "react";
import { explain } from "../services/http";

type Result<T> = { data: T | undefined; pending: boolean; error: string };
export function useLoad<T>(fetcher: () => Promise<T>) {
  const [tick, setTick] = useState(0);
  const [result, setResult] = useState<Result<T>>({
    data: undefined,
    pending: true,
    error: "",
  });
  const lastFetcher = useRef(fetcher);
  useEffect(() => {
    let current = true;
    const sameResource = lastFetcher.current === fetcher;
    lastFetcher.current = fetcher;
    setResult((prev) => ({
      pending: true,
      data: sameResource ? prev.data : undefined,
      error: "",
    }));
    void fetcher()
      .then((data) => {
        if (current) setResult({ data, pending: false, error: "" });
      })
      .catch((error) => {
        if (current)
          setResult({ data: undefined, pending: false, error: explain(error) });
      });
    return () => {
      current = false;
    };
  }, [fetcher, tick]);
  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { ...result, reload };
}
