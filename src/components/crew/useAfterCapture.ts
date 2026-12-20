import { useEffect, useRef, useState } from 'react';

// A confirmation belongs to one mounted draft and one shutter callback only.
export function useAfterCapture(source: object | undefined) {
  const ticket = useRef<object | null>(null);
  const [accepted,setAccepted] = useState<object | null>(null);
  useEffect(() => {
    ticket.current = null;
    setAccepted(null);
    return () => { ticket.current = null; };
  }, [source]);
  const reset = () => { ticket.current = null; setAccepted(null); };
  const ready = !!source && !!accepted && ticket.current === accepted;
  return { ready, reset, confirm() {
    if (!source) return;
    ticket.current = {};
    setAccepted(ticket.current);
  }, consume(time:string, finish?:string) {
    if (!ready || ticket.current !== accepted) return false;
    reset();
    const at = Date.parse(time);
    return !!finish && at >= Date.parse(finish) && at <= Date.now();
  }};
}
