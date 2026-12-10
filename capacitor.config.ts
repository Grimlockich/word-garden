import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.wordgarden.game',
  appName: 'Сад слов',
  webDir: 'dist',
  android: { allowMixedContent: false },
};
export default config;
