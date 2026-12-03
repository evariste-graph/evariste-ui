/**
 * Local workspace identity hooks for Évariste UI.
 */
import type { ReactNode } from 'react';

export const LOCAL_BEARER_TOKEN = 'evariste-local';

export type AppAuthState = {
  isLoaded: boolean;
  isSignedIn: boolean;
  userId: string | null;
  getToken: () => Promise<string | null>;
};

export type AppUser = {
  id: string;
  fullName: string | null;
  firstName: string | null;
  username: string | null;
  primaryEmailAddress: { emailAddress: string } | null;
};

export type AppUserState = {
  isLoaded: boolean;
  isSignedIn: boolean;
  user: AppUser | null;
};

const LOCAL_USER: AppUser = {
  id: 'local-user',
  fullName: 'Local Workspace',
  firstName: 'Local',
  username: 'local',
  primaryEmailAddress: { emailAddress: 'local@evariste.local' },
};

const localGetToken = async (): Promise<string | null> => LOCAL_BEARER_TOKEN;

export function useAppAuth(): AppAuthState {
  return {
    isLoaded: true,
    isSignedIn: true,
    userId: LOCAL_USER.id,
    getToken: localGetToken,
  };
}

export function useAppUser(): AppUserState {
  return {
    isLoaded: true,
    isSignedIn: true,
    user: LOCAL_USER,
  };
}

export function AppSignedIn({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function AppSignedOut(_props: { children: ReactNode }) {
  return null;
}
