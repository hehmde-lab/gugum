import { useEffect, useState } from 'react';

const mobileViewportQuery = '(max-width: 700px)';
export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(mobileViewportQuery).matches);

  useEffect(() => {
    const mediaQuery = window.matchMedia(mobileViewportQuery);
    const updateIsMobile = () => setIsMobile(mediaQuery.matches);
    mediaQuery.addEventListener('change', updateIsMobile);
    return () => mediaQuery.removeEventListener('change', updateIsMobile);
  }, []);

  return isMobile;
}
