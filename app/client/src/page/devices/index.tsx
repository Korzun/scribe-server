import { Page } from '@korzun/design/component';

import { DeviceList } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadDevices } from '~/lib/dashboard';

/** The Macs enrolled in the library, each a link to its page. */
export const DevicesPage = () => {
  const [devices] = useLoaded(loadDevices, "Couldn't load devices");
  return (
    <Page documentTitle="Devices" bottomNav>
      <DeviceList
        devices={devices.value?.devices}
        failed={devices.failed && !devices.value}
        now={devices.loadedAt}
      />
    </Page>
  );
};
