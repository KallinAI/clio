import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Adds to app.json the one setting that depends on how the app is being built.
 *
 * The installed app talks to the server over HTTPS only. Test builds for the
 * emulator talk to a server on this computer over plain HTTP, which Android
 * refuses unless the build says so. ALLOW_HTTP=1 makes such a test build.
 * The setting is always written, so a normal build after a test build turns it off again.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const allowHttp = process.env.ALLOW_HTTP === "1";
  return {
    ...config,
    name: config.name ?? "Forget Me Not",
    slug: config.slug ?? "forget-me-not",
    plugins: [...(config.plugins ?? []), ["expo-build-properties", { android: { usesCleartextTraffic: allowHttp } }]],
  };
};
