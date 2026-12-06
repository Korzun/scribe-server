import { Page } from '@korzun/design/component';
import { useToast } from '@korzun/design/toast';

import { AssistantList } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { disconnectGrant, loadGrants, loadStatus } from '~/lib/dashboard';

/** The AI assistants connected through MCP. */
export const AssistantsPage = () => {
  const toast = useToast();
  const [grants, refresh] = useLoaded(loadGrants, "Couldn't load assistants");
  // Only explains an empty list, so a failure here stays quiet.
  const [status] = useLoaded(loadStatus, null);

  const disconnect = async (id: string) => {
    const result = await disconnectGrant(id);
    if (!result.ok) toast("Couldn't disconnect the assistant", 'error');
    await refresh();
  };

  return (
    <Page documentTitle="Assistants" bottomNav>
      <AssistantList
        grants={grants.value?.grants}
        failed={grants.failed && !grants.value}
        mcpEnabled={status.value?.mcp}
        now={grants.loadedAt}
        onDisconnect={disconnect}
      />
    </Page>
  );
};
