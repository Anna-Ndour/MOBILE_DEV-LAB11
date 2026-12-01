import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  Pressable,
  Alert,
  Linking,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Image } from "expo-image";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useRouter, useLocalSearchParams } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";
import { File, Paths } from "expo-file-system";
import * as Haptics from "expo-haptics";
import { Bubble } from "@/components/Bubble";
import { Message } from "@/types/message";
import { CONTACTS } from "@/data/contacts";
import {
  getOrCreateConversation,
  getMessages,
  sendMessage,
  subscribeToMessages,
  setTypingStatus,
  subscribeToTypingStatus,
} from "@/services/database";
import { MessageRow, mapMessageRowToUiMessage } from "@/types/database";
import { useAuth } from "@/context/auth";

// stop "typing" after 2 seconds without a key press
const TYPING_STOP_DELAY = 2000;

// hide the other user's "typing" if no update arrives for 5 seconds
const TYPING_SAFETY_DELAY = 5000;

export default function Chat() {
  const router = useRouter();
  const { userId } = useAuth();
  const currentUserId = userId ?? "me";

  // contact passed by the detail screen, Awa Diop (c1) by default
  const params = useLocalSearchParams<{
    contactId?: string;
    contactName?: string;
    contactProgram?: string;
  }>();
  const contactId = params.contactId ?? "c1";
  const contact = CONTACTS.find((c) => c.id === contactId);
  const contactName = params.contactName ?? contact?.name ?? "Awa Diop";
  const contactProgram = params.contactProgram ?? contact?.program ?? "";

  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [isProcessingMedia, setIsProcessingMedia] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [otherIsTyping, setOtherIsTyping] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const flatListRef = useRef<FlatList<Message>>(null);

  // typing state of this phone, kept in refs so it does not re-render
  const isTypingRef = useRef(false);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Trigger haptic feedback safely (handling web/simulator where unsupported)
  const safeHaptic = async (type: "light" | "success" | "warning") => {
    try {
      if (type === "light") {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } else if (type === "success") {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else if (type === "warning") {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      }
    } catch {
      // Haptics unavailable on platform
    }
  };

  // add a message from Supabase only if it is not already in the list
  const addMessageIfNew = (row: MessageRow) => {
    setMessages((prev) => {
      const alreadyThere = prev.some((m) => m.id === row.id);
      if (alreadyThere) {
        return prev;
      }
      return [...prev, mapMessageRowToUiMessage(row, currentUserId)];
    });

    // the other user sent a message, so they are not typing anymore
    if (row.sender_id !== currentUserId) {
      setOtherIsTyping(false);
    }
  };

  // find the conversation, load its history and listen for new messages
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const start = async () => {
      setIsLoading(true);
      setErrorText(null);
      setMessages([]);
      setConversationId(null);

      try {
        const conversation = await getOrCreateConversation(
          [currentUserId, contactId],
          contactName
        );
        if (cancelled) return;

        // listen first, so no message is lost while the history loads
        unsubscribe = subscribeToMessages(conversation.id, (row) => {
          addMessageIfNew(row);
        });

        const rows = await getMessages(conversation.id);
        if (cancelled) return;

        // history first, then any live message that arrived meanwhile
        const loaded = rows.map((row) => mapMessageRowToUiMessage(row, currentUserId));
        setMessages((prev) => {
          const extra = prev.filter((m) => !loaded.some((l) => l.id === m.id));
          return [...loaded, ...extra];
        });
        setConversationId(conversation.id);
      } catch (error) {
        console.error("Error loading conversation:", error);
        if (!cancelled) {
          setErrorText("Could not load the conversation. Check your connection.");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    start();

    // stop listening when the screen closes or the contact changes
    return () => {
      cancelled = true;
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [contactId, contactName, currentUserId, reloadCount]);

  // listen to the other user's typing status
  useEffect(() => {
    if (!conversationId) return;

    const unsubscribe = subscribeToTypingStatus(conversationId, (payload) => {
      // ignore my own typing events
      if (payload.userId === currentUserId) return;

      setOtherIsTyping(payload.isTyping);

      // restart the safety timer in case the "false" event never arrives
      if (typingSafetyTimerRef.current) {
        clearTimeout(typingSafetyTimerRef.current);
      }
      if (payload.isTyping) {
        typingSafetyTimerRef.current = setTimeout(() => {
          setOtherIsTyping(false);
        }, TYPING_SAFETY_DELAY);
      }
    });

    // on leave: tell the others I stopped typing, then clean everything
    return () => {
      if (typingStopTimerRef.current) {
        clearTimeout(typingStopTimerRef.current);
      }
      if (typingSafetyTimerRef.current) {
        clearTimeout(typingSafetyTimerRef.current);
      }
      if (isTypingRef.current) {
        isTypingRef.current = false;
        setTypingStatus(conversationId, currentUserId, false).catch(() => {});
      }
      unsubscribe();
      setOtherIsTyping(false);
    };
  }, [conversationId, currentUserId]);

  // send my typing status (not critical, so errors are ignored)
  const sendTypingStatus = async (isTyping: boolean) => {
    if (!conversationId) return;
    try {
      await setTypingStatus(conversationId, currentUserId, isTyping);
    } catch {
      // typing indicator is only a bonus
    }
  };

  // tell the others I stopped typing
  const stopTyping = () => {
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      sendTypingStatus(false);
    }
  };

  // called on every key press in the input
  const handleChangeText = (text: string) => {
    setDraft(text);

    if (text.trim().length === 0) {
      stopTyping();
      return;
    }

    // send "true" only once, when I start typing
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      sendTypingStatus(true);
    }

    // restart the 2 seconds inactivity timer
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
    }
    typingStopTimerRef.current = setTimeout(() => {
      stopTyping();
    }, TYPING_STOP_DELAY);
  };

  // 1. Text message sending
  const handleSendText = async () => {
    const trimmed = draft.trim();
    if (!trimmed || !conversationId) return;

    await safeHaptic("light");

    // clear the input right away and stop typing
    setDraft("");
    stopTyping();
    setIsSending(true);

    try {
      const row = await sendMessage({
        conversationId,
        senderId: currentUserId,
        kind: "text",
        text: trimmed,
      });
      addMessageIfNew(row);
      await safeHaptic("success");
    } catch (error) {
      console.error("Error sending message:", error);
      // give the text back so the user can try again
      setDraft(trimmed);
      await safeHaptic("warning");
      Alert.alert("Message not sent", "Check your connection and try again.");
    } finally {
      setIsSending(false);
    }
  };

  // 2. Photo capture with ImagePicker.launchCameraAsync and modern File/Paths from expo-file-system
  const handleTakePhoto = async () => {
    if (!conversationId) return;

    try {
      await safeHaptic("light");

      // Check and request camera permissions
      const permission = await ImagePicker.requestCameraPermissionsAsync();

      if (!permission.granted) {
        await safeHaptic("warning");
        if (!permission.canAskAgain) {
          Alert.alert(
            "Camera Permission Required",
            "Camera access has been disabled. Please enable camera access in your device settings to take photos.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Open Settings", onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert(
            "Permission Denied",
            "Camera permission is required to capture photos in chat."
          );
        }
        return;
      }

      setIsProcessingMedia(true);

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        quality: 0.8,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        setIsProcessingMedia(false);
        return;
      }

      const tempUri = result.assets[0].uri;

      // Persist the photo to the app's document directory using modern expo-file-system API
      const fileName = `photo_${Date.now()}.jpg`;
      const sourceFile = new File(tempUri);
      const persistentFile = new File(Paths.document, fileName);

      await sourceFile.copy(persistentFile);

      // save the photo message in Supabase
      const row = await sendMessage({
        conversationId,
        senderId: currentUserId,
        kind: "photo",
        uri: persistentFile.uri,
      });
      addMessageIfNew(row);
      await safeHaptic("success");
    } catch (error) {
      console.error("Error capturing photo:", error);
      Alert.alert("Error", "Could not capture or send the photo. Please try again.");
    } finally {
      setIsProcessingMedia(false);
    }
  };

  // 3. Location sharing with expo-location & handling approximate/permissions
  const handleShareLocation = async () => {
    if (!conversationId) return;

    try {
      await safeHaptic("light");

      // Check if location services are enabled on the device
      const servicesEnabled = await Location.hasServicesEnabledAsync();
      if (!servicesEnabled) {
        await safeHaptic("warning");
        Alert.alert(
          "Location Services Disabled",
          "Please enable location services on your device to share your current location."
        );
        return;
      }

      // Check/request foreground location permissions
      const permission = await Location.requestForegroundPermissionsAsync();

      if (!permission.granted) {
        await safeHaptic("warning");
        if (!permission.canAskAgain) {
          Alert.alert(
            "Location Permission Required",
            "Location permission was previously denied. Please enable it in device settings to share your location.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Open Settings", onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert(
            "Permission Denied",
            "Location permission is required to share your location."
          );
        }
        return;
      }

      setIsProcessingMedia(true);

      // Fetch current position with balanced accuracy
      const location = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      // Determine if location is approximate (coarse permission on Android or accuracy > 100m)
      const isApproximate =
        permission.android?.accuracy === "coarse" ||
        (location.coords.accuracy !== null && location.coords.accuracy > 100);

      // save the location message in Supabase
      const row = await sendMessage({
        conversationId,
        senderId: currentUserId,
        kind: "location",
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
        approximate: isApproximate,
      });
      addMessageIfNew(row);
      await safeHaptic("success");
    } catch (error) {
      console.error("Error sharing location:", error);
      Alert.alert("Error", "Could not retrieve or send your location. Please try again.");
    } finally {
      setIsProcessingMedia(false);
    }
  };

  // buttons are blocked until the conversation is ready
  const isBusy = isProcessingMedia || isSending || !conversationId;

  // what the list shows when there is no message
  const renderEmpty = () => {
    if (isLoading) {
      return (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="small" color="#1a5276" />
          <Text style={styles.loadingText}>Loading messages…</Text>
        </View>
      );
    }
    if (errorText) {
      return null;
    }
    return <Text style={styles.empty}>No messages yet. Say hello.</Text>;
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.screen}>
        {/* Header */}
        <View style={styles.header}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Text style={styles.backArrow}>‹</Text>
          </Pressable>

          <Image
            source={{ uri: `https://i.pravatar.cc/100?u=${contactId}` }}
            style={styles.avatar}
            contentFit="cover"
          />

          <View style={styles.headerInfo}>
            <Text style={styles.headerName}>{contactName}</Text>
            <Text style={styles.headerStatus}>{contactProgram}</Text>
          </View>
        </View>

        {/* Error banner with a retry button */}
        {errorText && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorText}</Text>
            <Pressable onPress={() => setReloadCount(reloadCount + 1)}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* Messages List wrapped with KeyboardAvoidingView */}
        <KeyboardAvoidingView
          style={styles.keyboardContainer}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={Platform.OS === "ios" ? 10 : 0}
        >
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={({ item }) => <Bubble message={item} />}
            ListEmptyComponent={renderEmpty()}
            ListHeaderComponent={
              <Text style={styles.dateLabel}>Today</Text>
            }
            style={styles.messages}
            contentContainerStyle={styles.messagesContent}
            onContentSizeChange={() => {
              if (messages.length > 0) {
                flatListRef.current?.scrollToEnd({ animated: true });
              }
            }}
          />

          {/* Typing indicator of the other user */}
          {otherIsTyping && (
            <View style={styles.typingRow}>
              <Text style={styles.typingText}>{contactName} is typing…</Text>
            </View>
          )}

          {/* Action composer loading overlay if retrieving media/location */}
          {isProcessingMedia && (
            <View style={styles.processingIndicator}>
              <ActivityIndicator size="small" color="#1a5276" />
              <Text style={styles.processingText}>Processing...</Text>
            </View>
          )}

          {/* Footer with action buttons, input, and send */}
          <View style={styles.footer}>
            {/* Camera action button */}
            <Pressable
              style={({ pressed }) => [
                styles.actionButton,
                pressed && styles.actionButtonPressed,
              ]}
              onPress={handleTakePhoto}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel="Take Photo"
            >
              <Text style={styles.actionIcon}>📷</Text>
            </Pressable>

            {/* Location action button */}
            <Pressable
              style={({ pressed }) => [
                styles.actionButton,
                pressed && styles.actionButtonPressed,
              ]}
              onPress={handleShareLocation}
              disabled={isBusy}
              accessibilityRole="button"
              accessibilityLabel="Share Location"
            >
              <Text style={styles.actionIcon}>📍</Text>
            </Pressable>

            {/* Text input */}
            <TextInput
              style={styles.input}
              placeholder="Write a message…"
              placeholderTextColor="#94a3b8"
              value={draft}
              onChangeText={handleChangeText}
              multiline
              maxLength={1000}
            />

            {/* Send button */}
            <Pressable
              style={({ pressed }) => [
                styles.send,
                (!draft.trim() || isBusy) && styles.sendDisabled,
                pressed && styles.sendPressed,
              ]}
              onPress={handleSendText}
              disabled={!draft.trim() || isBusy}
              accessibilityRole="button"
              accessibilityLabel="Send Message"
            >
              {isSending ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <Text style={styles.sendLabel}>➤</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  screen: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    height: 60,
    backgroundColor: "#ffffff",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  backButton: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: -4,
  },
  backArrow: {
    fontSize: 28,
    lineHeight: 28,
    color: "#1a5276",
    fontWeight: "300",
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#e2e8f0",
  },
  headerInfo: {
    flex: 1,
    justifyContent: "center",
  },
  headerName: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#0f172a",
  },
  headerStatus: {
    fontSize: 12,
    color: "#64748b",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: "#fee2e2",
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: "#991b1b",
  },
  retryText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#1a5276",
  },
  messages: {
    flex: 1,
    backgroundColor: "#f8fafc",
  },
  messagesContent: {
    paddingVertical: 12,
  },
  loadingBox: {
    alignItems: "center",
    paddingVertical: 32,
    gap: 8,
  },
  loadingText: {
    color: "#94a3b8",
    fontSize: 14,
  },
  empty: {
    textAlign: "center",
    color: "#94a3b8",
    paddingVertical: 32,
    fontSize: 14,
  },
  dateLabel: {
    textAlign: "center",
    color: "#94a3b8",
    fontSize: 12,
    paddingBottom: 8,
  },
  typingRow: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    backgroundColor: "#f8fafc",
  },
  typingText: {
    fontSize: 12,
    fontStyle: "italic",
    color: "#64748b",
  },
  processingIndicator: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    backgroundColor: "#f1f5f9",
    gap: 8,
  },
  processingText: {
    fontSize: 13,
    color: "#475569",
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
    backgroundColor: "#ffffff",
  },
  actionButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#f1f5f9",
    justifyContent: "center",
    alignItems: "center",
  },
  actionButtonPressed: {
    backgroundColor: "#e2e8f0",
  },
  actionIcon: {
    fontSize: 18,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 40,
    maxHeight: 100,
    fontSize: 15,
    color: "#0f172a",
    backgroundColor: "#ffffff",
  },
  send: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#1a5276",
    justifyContent: "center",
    alignItems: "center",
  },
  sendDisabled: {
    opacity: 0.45,
  },
  sendPressed: {
    opacity: 0.8,
  },
  sendLabel: {
    color: "#ffffff",
    fontSize: 16,
    fontWeight: "600",
  },
});