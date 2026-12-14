import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { LlmError } from '@deepseek-ai/dsh-llm';
import {
  credentialKey, credentialRef, isCredentialRefName, isCredentialKeySegment,
  credentialKeyScope, credentialKeyId,
} from '@deepseek-ai/dsh-credentials';
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment';

const PI_AI_CREDENTIAL_SCOPE = 'llm-pi-ai';

function toPiCredential(record) {
  if (record === undefined) return undefined;
  if (record.kind === 'grant') return record.payload;
  return {
    type: 'api_key',
    ...(record.key === undefined ? {} : { key: record.key }),
    ...(record.env === undefined ? {} : { env: { ...record.env } }),
  };
}

// Match the SDK's JSON image of optional grant members without hiding invalid values.
function jsonImage(value) {
  if (Array.isArray(value)) return value.map((entry) => entry === undefined ? null : jsonImage(entry));
  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) => [key, jsonImage(entry)]));
  }
  return value;
}

function toRecord(credential) {
  if (credential.type !== 'api_key') return { kind: 'grant', payload: jsonImage(credential) };
  return {
    kind: 'api-key',
    ...(credential.key === undefined ? {} : { key: credential.key }),
    ...(credential.env === undefined ? {} : { env: { ...credential.env } }),
  };
}

function writableStore(ctx) {
  const store = ctx.get('credentials');
  if (store === undefined) throw new LlmError('model-split: no credentials service is mounted', 'NO_CREDENTIAL_STORE');
  return store;
}

/** Public pi-ai auth interfaces over the same record namespace as the native adapter. */
export function createPiAuthInjection(ctx) {
  return {
    credentials: {
      async read(provider) {
        if (!isCredentialKeySegment(provider)) return undefined;
        return toPiCredential(await ctx.get('credentials')?.readRecord(credentialKey(PI_AI_CREDENTIAL_SCOPE, provider)));
      },
      async list() {
        return (await ctx.get('credentials')?.listRecords() ?? [])
          .filter((entry) => credentialKeyScope(entry.key) === PI_AI_CREDENTIAL_SCOPE)
          .map((entry) => ({ providerId: credentialKeyId(entry.key), type: entry.kind === 'api-key' ? 'api_key' : 'oauth' }));
      },
      async modify(provider, mutate) {
        if (!isCredentialKeySegment(provider)) {
          throw new LlmError(`model-split: provider "${provider}" cannot address a credential record; use apiKeyEnv`, 'UNSTORABLE_PROVIDER_ID');
        }
        return toPiCredential(await writableStore(ctx).modifyRecord(credentialKey(PI_AI_CREDENTIAL_SCOPE, provider), async (current) => {
          const next = await mutate(toPiCredential(current));
          return next === undefined ? undefined : toRecord(next);
        }));
      },
      async delete(provider) {
        if (!isCredentialKeySegment(provider)) return;
        await writableStore(ctx).deleteRecord(credentialKey(PI_AI_CREDENTIAL_SCOPE, provider));
      },
    },
    authContext: {
      async env(name) {
        if (isCredentialRefName(name)) {
          const hit = await ctx.get('credentials')?.resolve(credentialRef(name));
          if (hit !== undefined) return hit.value;
        }
        return launchEnvironmentOf(ctx).get(name)?.value;
      },
      async fileExists(path) {
        const expanded = path === '~' || path.startsWith('~/')
          ? resolve(homedir(), path.slice(1).replace(/^\//, '')) : path;
        try {
          await access(expanded);
          return true;
        } catch {
          return false;
        }
      },
    },
  };
}
