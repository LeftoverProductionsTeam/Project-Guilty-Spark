import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Bootstrap } from './types';
import { profileEnd, profileStart } from './profiling.ts';
export const native = isTauri();
export async function call<T>(command: string, args?: Record<string, unknown> | Uint8Array, headers?: Record<string,string>): Promise<T> {
  if (!native)
    throw new Error(
      'This operation needs the Guilty Spark desktop application. The browser preview has no filesystem or Steam access.',
    );
  const started = profileStart();
  try {
    return await invoke<T>(command, args, headers ? {headers} : undefined);
  } finally {
    profileEnd('spark.ipc.' + command, started);
  }
}
export const browserBootstrap: Bootstrap = {
  apiVersion: 1,
  applicationVersion: '1.0.0',
  installation: {
    steamPath: null,
    steamExecutable: null,
    mccPath: null,
    halo1Installed: false,
    libraries: [],
    editingTools: null,
    manifestPath: null,
    running: false,
    diagnostics: [],
  },
  managed: null,
  settings: {
    steamDirectory: null,
    mccDirectory: null,
    invaderDirectory: null,
    hekFlavor: null,
    resourceDirectory: null,
    metadataTemplateDirectory: null,
    nativeExecutable: null,
    autoBuild: true,
  },
  entries: [],
  dataDirectory: 'Desktop application required',
  inboxDirectory: 'Desktop application required',
  diagnostics: [
    'Browser preview · Native import, persistence and Steam integration are available in the compiled desktop application.',
  ],
  logs: [],
};
