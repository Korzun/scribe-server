import { Navigate, Outlet, useLocation } from 'react-router';

import { LoadingPage } from '../page';
import { useAuth } from '../provider/auth';
import * as path from './path-internal';

export const ProtectedRoute = () => {
  const { signedIn, loading, signedOutOnPurpose } = useAuth();
  const location = useLocation();
  if (!signedIn && loading) {
    return <LoadingPage />;
  }
  if (!signedIn) {
    // Remember the page to come back to after signing in, unless the owner signed
    // out on purpose: then there is none, and signing in starts on the home page.
    return (
      <Navigate
        to={path.login()}
        state={signedOutOnPurpose ? undefined : { from: location }}
        replace
      />
    );
  }
  return <Outlet />;
};
