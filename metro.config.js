const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

const config = getDefaultConfig(__dirname);
const resolveExpo = config.resolver.resolveRequest;
const store = path.join(__dirname, "src/state/store.ts");

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    process.env.EXPO_PUBLIC_PITCHSIDE_TEST_FIXTURES !== "1" &&
    context.originModulePath === store &&
    moduleName === "../data/seed.json"
  ) {
    // The app's only fixture import should resolve to nothing in public builds.
    return { type: "empty" };
  }
  return resolveExpo
    ? resolveExpo(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
