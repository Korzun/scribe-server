import { NavDesktop, NavMobile, type NavIconItem } from '@korzun/design/component';
import { BooksIcon, DeviceIcon, KeyIcon, UserIcon } from '@korzun/design/icon';
import { Outlet, useLocation } from 'react-router';

import * as path from './path-internal';

/**
 * The signed-in chrome: the top tabs on a wide screen and the floating bar on
 * a phone (each hides itself at the other width), above the page. Every page
 * under it passes `bottomNav` so its last card clears the phone bar.
 */
export const NavLayout = () => {
  const { pathname } = useLocation();

  const main: NavIconItem[] = [
    { to: path.home(), label: 'Storage', Icon: BooksIcon, active: pathname === path.home() },
    {
      to: path.devices(),
      label: 'Devices',
      Icon: DeviceIcon,
      active: pathname === path.devices(),
    },
    {
      to: path.assistants(),
      label: 'Assistants',
      Icon: KeyIcon,
      active: pathname === path.assistants(),
    },
  ];
  const account: NavIconItem = {
    to: path.account(),
    label: 'Account',
    Icon: UserIcon,
    active: pathname === path.account(),
  };

  return (
    <>
      <NavDesktop items={[...main, account]} />
      {/* Account is one destination, so its side is a circle for good. */}
      <NavMobile
        main={{
          items: main,
          collapsed: { to: path.home(), label: 'Storage', Icon: BooksIcon, active: false },
        }}
        settings={{ items: [], collapsed: account }}
        expanded="main"
      />
      <Outlet />
    </>
  );
};
