import { type ApiResult, serverMessage } from './api';

/**
 * A failed key operation (change password, new recovery codes, approve an
 * assistant) worded for a toast; never carries a secret.
 */
export const keyFailure = (result: Extract<ApiResult<unknown>, { ok: false }>): string => {
  switch (result.status) {
    case 400:
      return result.error === 'Invalid secret key'
        ? "That doesn't look like a Secret Key"
        : result.error;
    case 401:
      return 'Invalid credentials';
    case 429:
      return serverMessage(result) ?? 'Too many attempts — please wait a moment and try again';
    case 0:
      return 'Network error — please try again';
    default:
      return result.error;
  }
};
