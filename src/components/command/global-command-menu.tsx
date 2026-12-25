'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { type ComponentType, useEffect, useState } from 'react';
import type { CommandMenuDialogProps } from '@/components/command/command-menu-dialog';

interface GlobalCommandMenuProps {
  isDemoMode: boolean;
}

const isTypingTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea') {
    return true;
  }

  if (target.isContentEditable) {
    return true;
  }

  return Boolean(target.closest('[contenteditable="true"]'));
};

/** Listens for the shortcut on every page; the menu itself is loaded on first use. */
export function GlobalCommandMenu({ isDemoMode }: GlobalCommandMenuProps) {
  const pathname = usePathname();
  const searchParamsString = useSearchParams().toString();
  const [open, setOpen] = useState(false);
  const [Dialog, setDialog] = useState<ComponentType<CommandMenuDialogProps> | null>(null);

  useEffect(() => {
    setOpen(false);
  }, [pathname, searchParamsString]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        if (isTypingTarget(event.target)) {
          return;
        }
        event.preventDefault();
        setOpen((previous) => !previous);
      }

      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open || Dialog) {
      return;
    }

    // Loaded by hand rather than with next/dynamic: a failed chunk request
    // should leave the menu closed, not trip the app-wide error boundary.
    let active = true;
    import('@/components/command/command-menu-dialog')
      .then((module) => {
        if (active) setDialog(() => module.CommandMenuDialog);
      })
      .catch((error) => {
        console.error('Failed to load command menu', error);
        if (active) setOpen(false);
      });

    return () => {
      active = false;
    };
  }, [Dialog, open]);

  return Dialog ? <Dialog open={open} setOpen={setOpen} isDemoMode={isDemoMode} /> : null;
}
