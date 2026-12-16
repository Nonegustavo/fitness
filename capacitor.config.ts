import type { CapacitorConfig } from '@capacitor/cli'

// The Android app wraps the same web build (`npm run build:android`) and adds Health Connect.
const config: CapacitorConfig = {
  appId: 'io.github.nonegustavo.fitness',
  appName: 'NoneFit',
  webDir: 'dist',
  plugins: {
    // Habit reminders and the end of the rest timer: the app's clipboard in the status bar, in its green.
    LocalNotifications: { smallIcon: 'ic_stat_fitness', iconColor: '#4DB6AE' },
  },
}

export default config
