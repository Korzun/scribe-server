import { Page } from '@korzun/design/component';
import { useToast } from '@korzun/design/toast';

import { DeviceList } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadDevices, renameDevice, revokeDevice } from '~/lib/dashboard';

/** The Macs enrolled in the library: rename or revoke them. */
export const DevicesPage = () => {
  const toast = useToast();
  const [devices, refresh] = useLoaded(loadDevices, "Couldn't load devices");

  const rename = async (id: string, name: string) => {
    const result = await renameDevice(id, name);
    if (!result.ok) {
      toast(
        result.status === 409 ? 'That Mac has been revoked' : "Couldn't rename the Mac",
        'error'
      );
    }
    await refresh();
    return result.ok;
  };

  const revoke = async (id: string) => {
    const result = await revokeDevice(id);
    if (!result.ok) toast("Couldn't revoke the Mac", 'error');
    await refresh();
  };

  return (
    <Page documentTitle="Devices" bottomNav>
      <DeviceList
        devices={devices.value?.devices}
        failed={devices.failed && !devices.value}
        now={devices.loadedAt}
        onRename={rename}
        onRevoke={revoke}
      />
    </Page>
  );
};
