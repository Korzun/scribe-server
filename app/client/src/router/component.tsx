import { BrowserRouter, Navigate, Route, Routes } from 'react-router';

import {
  AccountPage,
  AssistantPage,
  AssistantsPage,
  ConnectPage,
  DevicePage,
  DevicesPage,
  LoginPage,
  MeetingPage,
  MeetingsPage,
  RecoverPage,
  ResetPage,
  SetupPage,
} from '~/page';

import { NavLayout } from './nav-layout';
import * as path from './path-internal';
import { ProtectedRoute } from './protected-route';
import { UnprotectedRoute } from './unprotected-route';

export const AppRouter = () => {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<UnprotectedRoute />}>
          <Route path={path.login()} element={<LoginPage />} />
          <Route path={path.recover()} element={<RecoverPage />} />
          <Route path={path.reset()} element={<ResetPage />} />
          <Route path={path.setup()} element={<SetupPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          {/* Consent is a one-off screen an assistant sends the owner to: no nav. */}
          <Route path={path.connect()} element={<ConnectPage />} />
          <Route element={<NavLayout />}>
            <Route path={path.home()} element={<MeetingsPage />} />
            <Route path={path.meetingPattern()} element={<MeetingPage />} />
            {/* Storage was a page of its own: its figures are on Account now. */}
            <Route path="/storage" element={<Navigate to={path.account()} replace />} />
            <Route path={path.devices()} element={<DevicesPage />} />
            <Route path={path.devicePattern()} element={<DevicePage />} />
            <Route path={path.assistants()} element={<AssistantsPage />} />
            <Route path={path.assistantPattern()} element={<AssistantPage />} />
            <Route path={path.account()} element={<AccountPage />} />
          </Route>
          <Route path="*" element={<Navigate to={path.home()} replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
};
