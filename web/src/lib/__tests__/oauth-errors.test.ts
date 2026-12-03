import { describe, expect, it } from 'vitest';
import { mapOAuthError } from '../oauth-errors';

const DECLINED = 'You declined the sign-in request. Please try again and allow access.';
const CANCELLED = 'Sign-in was cancelled.';
const NOT_LOADED = 'Could not open the sign-in page. Check your internet connection and try again.';
const NETWORK = 'A network error occurred. Check your internet connection and try again.';
const TIMEOUT = 'Sign-in timed out. Please try again.';
const GENERIC = 'Something went wrong. Please try again.';

describe('mapOAuthError', () => {
  it.each([
    ['access_denied', DECLINED],
    ['error=access_denied&x=1', DECLINED],
    ['user_cancelled', CANCELLED],
    ['The User cancelled the flow', CANCELLED],
    ['USER_CANCELLED', CANCELLED],
    ['Authorization page could not be loaded.', NOT_LOADED],
    ['page NOT LOADED', NOT_LOADED],
    ['request cancelled', CANCELLED],
    ['request canceled', CANCELLED],
    ['window DISMISSED', CANCELLED],
    ['window closed', CANCELLED],
    ['The user did not approve access.', CANCELLED],
    ['network_error', NETWORK],
    ['net::ERR_INTERNET_DISCONNECTED', NETWORK],
    ['err_failed', NETWORK],
    ['popup_closed', CANCELLED],
    ['Popup Closed', CANCELLED],
    ['request timed out', TIMEOUT],
    ['request timeout', TIMEOUT],
    ['request timedout', TIMEOUT],
    ['TIMED OUT', TIMEOUT],
    ['', GENERIC],
    ['something odd', GENERIC],
    ['time', GENERIC],
  ])('maps %j', (msg, expected) => {
    expect(mapOAuthError(msg)).toBe(expected);
  });
});
