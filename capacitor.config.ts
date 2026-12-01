import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kshammer.opusidle',
  appName: 'Opus',
  webDir: 'dist',
  android: {
    backgroundColor: '#F7F4EE'
  },
  plugins: {
    LocalNotifications: {
      iconColor: '#9A7438'
    }
  }
};

export default config;
