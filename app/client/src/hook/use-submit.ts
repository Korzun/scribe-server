import { type FormEvent, useRef, useState } from 'react';

/**
 * A form's submit handler that runs `run` once at a time: a submit while one is
 * in flight (a second Enter) is dropped, not queued. React's form actions
 * (`useActionState`) queue a second submit and run it after the first, which
 * would send a request twice. Pass the handler to `<form onSubmit>`.
 */
export const useSubmit = (run: () => Promise<void>): [(event?: FormEvent) => void, boolean] => {
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (running.current) return;
    running.current = true;
    setPending(true);
    run()
      // A form has no caller to throw to; log it rather than leave the rejection unhandled.
      .catch((error: unknown) => console.error(error))
      .finally(() => {
        running.current = false;
        setPending(false);
      });
  };

  return [submit, pending];
};
