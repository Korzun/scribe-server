import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '~/test-utils';

import { json, library, installFakeApi } from '../test-api';
import { StoragePage } from './index';

const api = installFakeApi();
const renderPage = () => renderWithProviders(<StoragePage />, { auth: { signedIn: true } });

describe('StoragePage', () => {
  it('renders the storage numbers and the job queue from the API', async () => {
    renderPage();

    expect(await screen.findByText('12.3 MB')).toBeInTheDocument();
    expect(screen.getByText('41')).toBeInTheDocument();
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(await screen.findByText('Done')).toBeInTheDocument();
    expect(screen.getByText('Waiting').nextElementSibling).toHaveTextContent('2');
    expect(screen.getByText('In progress').nextElementSibling).toHaveTextContent('1');
    expect(screen.getByText('0f1e2d3c…')).toBeInTheDocument();
  });

  it('Empty now is disabled when nothing awaits purge', async () => {
    api.routes['/api/v1/library'] = () => json(200, library(0));
    renderPage();

    const button = await screen.findByRole('button', { name: 'Empty now' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    await userEvent.setup().click(button);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('Empty now confirms, purges and refetches the library', async () => {
    api.routes['/api/v1/library/purge'] = () => json(200, { purgedMeetings: 2, removedFiles: 5 });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Empty now' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'Remove the files of 2 deleted meetings now? They are already gone from every Mac.'
      )
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Empty now' }));

    await waitFor(() => expect(api.calls('/api/v1/library/purge', 'POST')).toHaveLength(1));
    await waitFor(() => expect(api.calls('/api/v1/library', 'GET')).toHaveLength(2));
  });

  it('toasts when the purge fails', async () => {
    api.routes['/api/v1/library/purge'] = () => json(500, { error: 'x' });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Empty now' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Empty now' }));
    expect(await screen.findByText("Couldn't empty the deleted meetings")).toBeInTheDocument();
  });

  it('a failed load shows the inline error and a toast, card by card', async () => {
    api.routes['/api/v1/library'] = () => json(500, { error: 'boom' });
    renderPage();

    expect(await screen.findByText("Couldn't load storage")).toBeInTheDocument();
    expect(screen.getByText("Couldn't load")).toBeInTheDocument();
    // The jobs still render.
    expect(await screen.findByText('Done')).toBeInTheDocument();
  });

  it('toasts when the jobs fail to load', async () => {
    api.routes['/api/v1/jobs'] = () => json(500, { error: 'x' });
    renderPage();
    expect(await screen.findByText("Couldn't load jobs")).toBeInTheDocument();
  });
});
