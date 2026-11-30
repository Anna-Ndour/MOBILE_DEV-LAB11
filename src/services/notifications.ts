import { Platform } from "react-native";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { getUsersByIds, updateUserPushToken } from "@/services/database";

const EXPO_PUSH_ENDPOINT = "https://exp.host/--/api/v2/push/send";

/**
 * Configure how incoming notifications behave while the app is in the foreground.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function isValidExpoPushToken(token: string | null | undefined): token is string {
  if (!token) return false;
  return (
    token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[")
  );
}

/**
 * Registers the current device for Expo Push Notifications and persists the
 * resulting Expo Push Token to Supabase (`public.users.push_token`).
 */
export async function registerForPushNotificationsAsync(
  userId: string
): Promise<string | null> {
  if (Platform.OS === "web") {
    return null;
  }

  if (!Device.isDevice) {
    console.warn(
      "[Notifications] Push notifications require a physical device. Skipping token registration on simulator/emulator."
    );
    return null;
  }

  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("default", {
        name: "Default",
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#208AEF",
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== "granted") {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== "granted") {
      console.warn(
        "[Notifications] Push notification permission was not granted."
      );
      return null;
    }

    // TODO(Member 4): Set `extra.eas.projectId` in `app.json` after linking the
    // project with `eas init` / EAS Build so `getExpoPushTokenAsync` resolves the
    // production EAS project ID on physical devices.
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    if (!projectId) {
      console.warn(
        "[Notifications] No EAS projectId found in app config (`extra.eas.projectId`). " +
          "Skipping Expo push token retrieval until Member 4 configures EAS Build."
      );
      return null;
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({
      projectId,
    });
    const token = tokenResponse.data;

    try {
      await updateUserPushToken(userId, token);
    } catch (dbError) {
      console.warn(
        `[Notifications] Obtained Expo Push Token (${token}) but failed to save to Supabase:`,
        dbError
      );
    }

    return token;
  } catch (error) {
    console.warn(
      "[Notifications] Failed to register for push notifications:",
      error
    );
    return null;
  }
}

export interface SendPushNotificationParams {
  recipientUserIds: string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/**
 * Fetches recipient user rows from Supabase, filters for valid Expo push tokens,
 * and dispatches remote push notifications via Expo's Push API.
 *
 * Errors are caught and logged so push failures never crash message sending.
 */
export async function sendPushNotificationToUsers(
  params: SendPushNotificationParams
): Promise<void> {
  const { recipientUserIds, title, body, data } = params;

  const uniqueIds = Array.from(new Set(recipientUserIds)).filter(Boolean);
  if (uniqueIds.length === 0) {
    return;
  }

  try {
    const recipients = await getUsersByIds(uniqueIds);
    const validTokens = Array.from(
      new Set(
        recipients
          .map((user) => user.push_token)
          .filter(isValidExpoPushToken)
      )
    );

    if (validTokens.length === 0) {
      return;
    }

    const messages = validTokens.map((to) => ({
      to,
      sound: "default" as const,
      title,
      body,
      data: data ?? {},
    }));

    const response = await fetch(EXPO_PUSH_ENDPOINT, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      console.warn(
        `[Notifications] Expo Push API returned HTTP ${response.status}: ${errorBody}`
      );
    }
  } catch (error) {
    console.warn(
      "[Notifications] Failed to send remote push notification:",
      error
    );
  }
}
