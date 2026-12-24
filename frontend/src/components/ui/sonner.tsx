import * as React from 'react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

const Toaster = ({ style, toastOptions, ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      position="bottom-left"
      duration={6000}
      expand
      offset={{ left: 104, bottom: 16 }}
      mobileOffset={{ left: 16, right: 16, bottom: 80 }}
      className="toaster group"
      toastOptions={{
        ...toastOptions,
        classNames: {
          ...toastOptions?.classNames,
          toast:
            'data-[styled=true]:bg-surface-1 data-[styled=true]:border data-[styled=true]:border-line data-[styled=true]:rounded-2xl data-[styled=true]:p-4 data-[styled=true]:text-fg data-[styled=true]:shadow-overlay max-w-[360px]',
        },
      }}
      style={
        {
          '--normal-bg': 'var(--color-surface-1)',
          '--normal-text': 'var(--color-fg)',
          '--normal-border': 'var(--color-line)',
          '--border-radius': '1rem',
          ...style,
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
