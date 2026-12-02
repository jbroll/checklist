import { Capacitor } from '@capacitor/core';
import { emailSignInAvailable, signInWithEmailLink } from '@jbroll/rowboat-auth-betterauth-react';
import { Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

interface EmailLinkButtonProps {
  callbackURL: string;
  errorCallbackURL?: string;
  className?: string;
}

// The browser redirect to auth.rkroll.com cannot return into a native shell, so it gets no button.
export function EmailLinkButton({
  callbackURL,
  errorCallbackURL,
  className,
}: EmailLinkButtonProps) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    let cancelled = false;
    emailSignInAvailable().then((ok) => !cancelled && setAvailable(ok));
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className={className ?? 'w-full justify-start gap-3 py-6 text-base'}
      onClick={() => signInWithEmailLink(callbackURL, errorCallbackURL)}
    >
      <Mail className="h-5 w-5" />
      Sign in with email
    </Button>
  );
}
