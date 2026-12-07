import { Page } from '@korzun/design/component';

import { AssistantList } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadAssistants } from '~/lib/activity';
import { loadStatus } from '~/lib/dashboard';

/** The AI assistants connected through MCP, and the revoked ones with activity kept. */
export const AssistantsPage = () => {
  const [assistants] = useLoaded(loadAssistants, "Couldn't load assistants");
  // Only explains an empty list, so a failure here stays quiet.
  const [status] = useLoaded(loadStatus, null);

  return (
    <Page documentTitle="Assistants" bottomNav>
      <AssistantList
        assistants={assistants.value?.assistants}
        failed={assistants.failed && !assistants.value}
        mcpEnabled={status.value?.mcp}
        now={assistants.loadedAt}
      />
    </Page>
  );
};
