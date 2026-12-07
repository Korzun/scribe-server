import { screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { NavLayout } from './nav-layout';

const renderAt = (pathname: string) =>
  renderWithProviders(
    <Routes>
      <Route element={<NavLayout />}>
        <Route path="*" element={<p>page</p>} />
      </Route>
    </Routes>,
    { initialEntries: [pathname] }
  );

/** The desktop bar: the first `nav` named Main. */
const desktopNav = () => screen.getAllByRole('navigation', { name: 'Main' })[0];

describe('NavLayout', () => {
  it('links Meetings, Storage, Devices, Assistants and Account, above the page', () => {
    renderAt('/');
    const nav = desktopNav();
    for (const [label, href] of [
      ['Meetings', '/'],
      ['Storage', '/storage'],
      ['Devices', '/devices'],
      ['Assistants', '/assistants'],
      ['Account', '/account'],
    ]) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
    expect(screen.getByText('page')).toBeInTheDocument();
  });

  it.each([
    ['/', 'Meetings'],
    ['/meetings/abc', 'Meetings'],
    ['/storage', 'Storage'],
    ['/devices', 'Devices'],
    ['/assistants', 'Assistants'],
    ['/assistants/c1', 'Assistants'],
    ['/account', 'Account'],
  ])('marks the tab for %s as the current page', (pathname, label) => {
    renderAt(pathname);
    const nav = desktopNav();
    expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('aria-current', 'page');
    expect(
      within(nav)
        .getAllByRole('link')
        .filter((l) => l.hasAttribute('aria-current'))
    ).toHaveLength(1);
  });
});
