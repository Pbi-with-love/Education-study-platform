import React, { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { BrowserRouter } from 'react-router';
import { Toaster } from '../components/ui/sonner';
import { createQueryClient } from '../lib/queryClient';

interface AppProvidersProps {
  children: React.ReactNode;
}

export const AppProviders: React.FC<AppProvidersProps> = ({ children }) => {
  const [queryClient] = useState(() => createQueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <BrowserRouter useTransitions={false}>{children}</BrowserRouter>
        <Toaster />
      </MotionConfig>
    </QueryClientProvider>
  );
};
