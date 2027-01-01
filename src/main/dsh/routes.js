const DSH_PROVIDER_BY_VENDOR = {
  deepseek: 'aster-deepseek',
  anthropic: 'aster-anthropic',
  google: 'aster-google',
};

/** Any catalog model from the three supported vendors maps to its native pi-ai route. */
function dshRouteForModel(model) {
  const provider = DSH_PROVIDER_BY_VENDOR[model?.vendor];
  if (!provider || !model?.pinnedModel) return null;
  return { provider, model: model.pinnedModel };
}

module.exports = { DSH_PROVIDER_BY_VENDOR, dshRouteForModel };
