import { useSearchParams } from 'react-router';

/** A list's choice, word and page live in the address. Leave a value out to get its default. */
export function useListParams() {
  const [params, setParams] = useSearchParams();

  const show = (values: Record<string, string | undefined>, replace = false) => {
    const search = new URLSearchParams(
      Object.entries(values).flatMap(([key, value]) => (value ? [[key, value]] : [])),
    );
    // Radix tabs report one click twice; the same address again must not fill Back.
    if (search.toString() === new URLSearchParams(window.location.search).toString()) return;
    setParams(search, { replace });
  };

  return [params, show] as const;
}
