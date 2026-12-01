import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import * as Notifications from "expo-notifications";
import { AuthProvider, useAuth } from "@/context/auth";
import { registerForPushNotificationsAsync } from "@/services/notifications";

function RootNavigator() {
  const router = useRouter();
  const segments = useSegments();
  const { session, userId, isLoading } = useAuth();

  // Redirect between /auth and the main app based on Supabase Auth session.
  useEffect(() => {
    if (isLoading) return;
    const inAuthScreen = segments[0] === "auth";

    if (!session && !inAuthScreen) {
      router.replace("/auth");
    } else if (session && inAuthScreen) {
      router.replace("/");
    }
  }, [session, isLoading, segments, router]);

  // Register push notifications for the signed-in user and handle taps.
  useEffect(() => {
    if (!userId) return;

    void registerForPushNotificationsAsync(userId);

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
  }, [router, userId]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" color="#1a5276" />
      </View>
    );
  }

  return (
    <Stack>
      <Stack.Screen name="auth" options={{ headerShown: false }} />
      <Stack.Screen name="(drawer)" options={{ headerShown: false }} />
      <Stack.Screen
        name="new-message"
        options={{ presentation: "modal", title: "New message" }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}
