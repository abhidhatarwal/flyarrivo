import { handleAppRequest } from '../src/server.mjs';
import { flushRemoteStore, hydrateRemoteStore } from '../src/data/store.mjs';

export default async function handler(req, res) {
  await hydrateRemoteStore();
  try {
    await handleAppRequest(req, res);
  } finally {
    await flushRemoteStore();
  }
}
