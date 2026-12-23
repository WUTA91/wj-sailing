import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cn.fushanbay.sailing',
  appName: '逐风·浮山湾',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    backgroundColor: '#041018',
    allowMixedContent: false,
  },
};

export default config;
