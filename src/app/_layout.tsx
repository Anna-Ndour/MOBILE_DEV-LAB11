import { useEffect } from "react";
import { Stack, useRouter } from "expo-router";
import * as Notifications from "expo-notifications";
import { registerForPushNotificationsAsync } from "@/services/notifications";

const CURRENT_USER_ID = "me";

export default function RootLayout() {
  const router = useRouter();

  useEffect(() => {
    void registerForPushNotificationsAsync(CURRENT_USER_ID);

    const receivedSubscription =
      Notifications.addNotificationReceivedListener((notification) => {
        console.log(
          "[Notifications] Foreground notification received:",
          notification.request.identifier
        );
      });

    const responseSubscription =
      Notifications.addNotificationResponseReceivedListener((response) => {
        const data = response.notification.request.content.data as
          | Record<string, unknown>
          | undefined;
        const conversationId =
          typeof data?.conversationId === "string"
            ? data.conversationId
            : undefined;
        const senderId =
          typeof data?.senderId === "string" ? data.senderId : undefined;
        const senderName =
          typeof data?.senderName === "string" ? data.senderName : undefined;

        if (conversationId) {
          router.push({
            pathname: "/contacts/chat",
            params: {
              conversationId,
              ...(senderId ? { contactId: senderId } : {}),
              ...(senderName ? { contactName: senderName } : {}),
            },
          });
        }
      });

    return () => {
      receivedSubscription.remove();
      responseSubscription.remove();
    };
  }, [router]);

  return (
    <Stack>
      <Stack.Screen name="(drawer)"    options={{ headerShown: false }} />
      <Stack.Screen name="new-message" options={{ presentation: "modal",
                                                  title: "New message" }} />
    </Stack>
  );
}
