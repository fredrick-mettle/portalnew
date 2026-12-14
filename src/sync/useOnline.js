// Online detection with a real server ping (navigator.onLine can lie on captive portals).
import { useEffect, useState } from 'react';
import { ping } from './api.js';

export function useOnlineStatus() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine !== false);

  useEffect(() => {
    let alive = true;
    async function check() {
      if (navigator.onLine === false) {
        if (alive) setOnline(false);
        return;
      }
      const ok = await ping();
      if (alive) setOnline(ok);
    }
    const onOnline = () => { check(); };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    check();
    const timer = setInterval(check, 30000);
    return () => {
      alive = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(timer);
    };
  }, []);

  return online;
}
