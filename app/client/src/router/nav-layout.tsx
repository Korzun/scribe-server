import { NavDesktop, NavMobile, type NavIconItem } from '@korzun/design/component';
import { BooksIcon, DeviceTabletIcon, KeyIcon, UserIcon, UsersIcon } from '@korzun/design/icon/outline';
import { Outlet, useLocation } from 'react-router';

import * as path from './path-internal';

/**
 * The signed-in chrome: the top tabs on a wide screen and the floating bar on
 * a phone (each hides itself at the other width), above the page. Every page
 * under it passes `bottomNav` so its last card clears the phone bar.
 *
 * A phone has room for fewer tabs, so its bar has two sides: the library
 * (Meetings, Storage) and the vault's settings (Devices, Assistants,
 * Account). The side holding the current page is the open one; the other is
 * a circle that leads to it.
 */
export const NavLayout = () => {
  const { pathname } = useLocation();

  const library: NavIconItem[] = [
    {
      to: path.home(),
      label: 'Meetings',
      Icon: UsersIcon,
      // A meeting's own page is still under Meetings.
      active: pathname === path.home() || pathname.startsWith('/meetings/'),
    },
    {
      to: path.storage(),
      label: 'Storage',
      Icon: BooksIcon,
      active: pathname === path.storage(),
    },
  ];
  const settings: NavIconItem[] = [
    {
      to: path.devices(),
      label: 'Devices',
      Icon: DeviceTabletIcon,
      active: pathname === path.devices() || pathname.startsWith('/devices/'),
    },
    {
      to: path.assistants(),
      label: 'Assistants',
      Icon: KeyIcon,
      // An assistant's activity is still under Assistants.
      active: pathname === path.assistants() || pathname.startsWith('/assistants/'),
    },
    {
      to: path.account(),
      label: 'Account',
      Icon: UserIcon,
      active: pathname === path.account(),
    },
  ];
  const inSettings = settings.some((item) => item.active);

  return (
    <>
      <NavDesktop items={[...library, ...settings]} />
      <NavMobile
        main={{
          items: library,
          collapsed: { to: path.home(), label: 'Meetings', Icon: UsersIcon, active: false },
        }}
        settings={{
          items: settings,
          collapsed: { to: path.account(), label: 'Account', Icon: UserIcon, active: false },
        }}
        expanded={inSettings ? 'settings' : 'main'}
      />
      <Outlet />
    </>
  );
};
