import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Badge } from '../../src/components/ui/badge';
import { Button } from '../../src/components/ui/button';
import { Card, CardTitle } from '../../src/components/ui/card';
import { Page, PageHeader } from '../../src/components/layout/Page';

describe('Shared UI components (Spec 031b)', () => {
  it('renders Button in every variant and size, forwards className and native attributes', () => {
    const variants = ['default', 'soft', 'secondary', 'ghost', 'destructive', 'light'] as const;
    const sizes = ['default', 'lg', 'icon'] as const;

    for (const variant of variants) {
      for (const size of sizes) {
        const { unmount } = render(
          <Button
            variant={variant}
            size={size}
            type="button"
            disabled
            aria-label={`btn-${variant}-${size}`}
            className="custom-btn-class"
          >
            {size === 'icon' ? 'X' : `${variant}-${size}`}
          </Button>,
        );
        const btn = screen.getByRole('button', { name: `btn-${variant}-${size}` });
        expect(btn).toBeDisabled();
        expect(btn).toHaveAttribute('type', 'button');
        expect(btn).toHaveAttribute('data-variant', variant);
        expect(btn).toHaveAttribute('data-size', size);
        expect(btn.className).toContain('custom-btn-class');
        unmount();
      }
    }
  });

  it('renders Card and CardTitle, forwarding className and native attributes', () => {
    render(
      <Card data-testid="test-card" id="card-1" className="custom-card">
        <CardTitle id="card-title-1" className="custom-title">
          Study Summary
        </CardTitle>
      </Card>,
    );

    const card = screen.getByTestId('test-card');
    expect(card).toHaveAttribute('id', 'card-1');
    expect(card.className).toContain('custom-card');
    expect(card.className).toContain('glass');

    const title = screen.getByText('Study Summary');
    expect(title).toHaveAttribute('id', 'card-title-1');
    expect(title.className).toContain('custom-title');
  });

  it('renders Badge in every variant, forwarding className and native attributes', () => {
    const variants = [
      'neutral',
      'primary',
      'accent',
      'success',
      'warning',
      'danger',
      'info',
      'secondary',
      'outline',
    ] as const;

    for (const variant of variants) {
      const { unmount } = render(
        <Badge variant={variant} data-testid={`badge-${variant}`} className="custom-badge">
          {variant}
        </Badge>,
      );
      const badge = screen.getByTestId(`badge-${variant}`);
      expect(badge).toHaveTextContent(variant);
      expect(badge.className).toContain('custom-badge');
      unmount();
    }
  });

  it('renders Page and PageHeader with title, description, optional action, className and native attributes', () => {
    render(
      <Page data-testid="page-frame" className="custom-page">
        <PageHeader
          id="explore-header"
          title="Explore the Network"
          description="Discover active study nodes and trending knowledge clusters."
          action={<Button type="button">Create room</Button>}
          className="custom-header"
        />
      </Page>,
    );

    const page = screen.getByTestId('page-frame');
    expect(page.className).toContain('custom-page');

    const heading = screen.getByRole('heading', { level: 2, name: 'Explore the Network' });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText('Discover active study nodes and trending knowledge clusters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create room' })).toBeInTheDocument();

    const header = document.getElementById('explore-header');
    expect(header).not.toBeNull();
    expect(header!.className).toContain('custom-header');
  });
});
