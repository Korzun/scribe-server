import { Page } from '@korzun/design/component';
import { useToast } from '@korzun/design/toast';

import { AssistantList } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadAssistants } from '~/lib/activity';
import { disconnectGrant, loadStatus } from '~/lib/dashboard';

/** The AI assistants connected through MCP, and the disconnected ones with activity kept. */
export const AssistantsPage = () => {
  const toast = useToast();
  const [assistants, refresh] = useLoaded(loadAssistants, "Couldn't load assistants");
  // Only explains an empty list, so a failure here stays quiet.
  const [status] = useLoaded(loadStatus, null);

  const disconnect = async (grantId: string) => {
    const result = await disconnectGrant(grantId);
    if (!result.ok) toast("Couldn't disconnect the assistant", 'error');
    await refresh();
  };

  return (
    <Page documentTitle="Assistants" bottomNav>
      <AssistantList
        assistants={assistants.value?.assistants}
        failed={assistants.failed && !assistants.value}
        mcpEnabled={status.value?.mcp}
        now={assistants.loadedAt}
        onDisconnect={disconnect}
      />
    </Page>
  );
};
