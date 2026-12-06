import { Page } from '@korzun/design/component';
import { useToast } from '@korzun/design/toast';

import { JobsCard, StorageCard } from '~/component';
import { useLoaded } from '~/hook/use-loaded';
import { loadJobs, loadLibrary, purgeDeleted } from '~/lib/dashboard';

/** The landing page: what the vault holds, and the reprocessing queue. */
export const StoragePage = () => {
  const toast = useToast();
  const [library, refreshLibrary] = useLoaded(loadLibrary, "Couldn't load storage");
  const [jobs] = useLoaded(loadJobs, "Couldn't load jobs");

  const purge = async () => {
    const result = await purgeDeleted();
    if (!result.ok) toast("Couldn't empty the deleted meetings", 'error');
    await refreshLibrary();
  };

  return (
    <Page documentTitle="Storage" bottomNav>
      <StorageCard
        storage={library.value?.storage}
        failed={library.failed && !library.value}
        onPurge={purge}
      />
      <JobsCard jobs={jobs.value} failed={jobs.failed && !jobs.value} now={jobs.loadedAt} />
    </Page>
  );
};
