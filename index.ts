import 'expo-router/entry';
import { AppRegistry, Platform } from 'react-native';
import { OFFLINE_DOWNLOAD_TASK } from './lib/offline/backgroundDownloads';

if (Platform.OS === 'android') {
  AppRegistry.registerHeadlessTask(OFFLINE_DOWNLOAD_TASK, () => async () => {
    const { runOfflineDownloadsInBackground } = await import('./lib/offlineDownloadManager');
    await runOfflineDownloadsInBackground();
  });

  const {
    registerWidgetConfigurationScreen,
    registerWidgetTaskHandler,
  } = require('react-native-android-widget') as typeof import('react-native-android-widget');
  const { WidgetConfigurationScreen } = require('./widgets/WidgetConfigurationScreen') as typeof import('./widgets/WidgetConfigurationScreen');
  const { widgetTaskHandler } = require('./widgets/widget-task-handler') as typeof import('./widgets/widget-task-handler');

  registerWidgetTaskHandler(widgetTaskHandler);
  registerWidgetConfigurationScreen(WidgetConfigurationScreen);
}
