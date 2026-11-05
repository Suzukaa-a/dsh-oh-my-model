/** Route-local request defaults through the public pi-ai ProviderStreams interface. */
export function createOutboundStreams(api, provider, outbound) {
  const captured = structuredClone(outbound);
  const wrap = (stream) => (model, context, options) => {
    const adjustment = model.provider === provider ? captured[`${provider}/${model.id}`] : undefined;
    if (adjustment === undefined) return stream(model, context, options);
    const requested = {
      ...model,
      ...(adjustment.wireId === undefined ? {} : { id: adjustment.wireId }),
      ...(adjustment.cost === undefined ? {} : { cost: adjustment.cost }),
    };
    return stream(requested, context, {
      ...options,
      samplingParams: { ...adjustment.samplingParams, ...options?.samplingParams },
    });
  };
  return { ...api, stream: wrap(api.stream), streamSimple: wrap(api.streamSimple) };
}
