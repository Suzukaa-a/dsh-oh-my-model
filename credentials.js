import { credentialRef, isCredentialRefName } from '@deepseek-ai/dsh-credentials';

/** Credentials cross into the store once; responses contain presence metadata only. */
export async function credentialOperation(ctx, body) {
  if (!['describe', 'set', 'unset'].includes(body.action)
    || typeof body.ref !== 'string' || !isCredentialRefName(body.ref)) {
    return { status: 400, payload: { code: 'invalid-credential-request', message: 'Choose an action and a valid credential reference.' } };
  }
  if (body.action === 'set' && (typeof body.value !== 'string' || body.value.trim() === '' || body.value.length > 65536)) {
    return { status: 400, payload: { code: 'invalid-credential-value', message: 'Enter a non-empty API key (up to 65536 characters).' } };
  }
  const store = ctx.get('credentials');
  if (store === undefined) {
    return { status: 503, payload: { code: 'credentials-unavailable', message: 'The credentials store is unavailable.' } };
  }
  try {
    const ref = credentialRef(body.ref);
    if (body.action === 'set') await store.set(ref, body.value);
    else if (body.action === 'unset') await store.unset(ref);
    const info = await store.describe(ref);
    return { status: 200, payload: { ok: true, info: {
      configured: info.configured === true,
      writable: info.writable === true,
      ...(typeof info.source === 'string' ? { source: info.source } : {}),
    } } };
  } catch {
    // Store errors can contain supplied values. Do not forward or log them.
    return { status: 500, payload: { code: 'credential-operation-failed', message: 'The credentials store could not complete the operation.' } };
  }
}
