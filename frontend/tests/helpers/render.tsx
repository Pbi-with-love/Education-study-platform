import React, { type ComponentType, type ReactElement, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  render as rtlRender,
  renderHook as rtlRenderHook,
  type RenderHookOptions,
  type RenderOptions,
} from '@testing-library/react';
import { createQueryClient } from '../../src/lib/queryClient';

function createWrapper(InnerWrapper?: ComponentType<{ children: ReactNode }>) {
  const queryClient = createQueryClient();
  return function QueryWrapper({ children }: { children: ReactNode }) {
    const content = InnerWrapper ? <InnerWrapper>{children}</InnerWrapper> : children;
    return <QueryClientProvider client={queryClient}>{content}</QueryClientProvider>;
  };
}

export function render(ui: ReactElement, options: RenderOptions = {}) {
  const { wrapper, ...rest } = options;
  return rtlRender(ui, { wrapper: createWrapper(wrapper), ...rest });
}

export function renderHook<Result, Props>(
  renderCallback: (initialProps: Props) => Result,
  options: RenderHookOptions<Props> = {},
) {
  const { wrapper, ...rest } = options;
  return rtlRenderHook(renderCallback, { wrapper: createWrapper(wrapper), ...rest });
}
